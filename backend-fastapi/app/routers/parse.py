import asyncio
import logging

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from app.config import EXPRESS_INTERNAL_URL, INTERNAL_API_SECRET, MAX_PAGES
from app.security import require_internal_secret
from app.services.parser import extract_pages, count_pages, PdfUnreadableError
from app.services.chunker import chunk_pages
from app.services.embeddings import embed_texts
from app.services.vector_store import upsert_chunks, delete_document_chunks, wait_until_searchable

logger = logging.getLogger("omniinsight.parse")
router = APIRouter(dependencies=[Depends(require_internal_secret)])

_INTERNAL_HEADERS = {"x-internal-secret": INTERNAL_API_SECRET}

# One document at a time: embedding is CPU- and memory-heavy, and a free-tier instance has 512MB.
_processing_slot = asyncio.Semaphore(1)


class ParseRequest(BaseModel):
    documentId: str = Field(min_length=1, max_length=64)


class ProcessingError(Exception):
    """A failure with a message that is safe and useful to show the user."""


class DocumentGone(Exception):
    """Express no longer has this document (deleted while processing)."""


async def _fetch_pdf_bytes(client: httpx.AsyncClient, document_id: str) -> bytes:
    # FastAPI pulls the file from Express rather than reading GridFS itself, keeping file access
    # behind one auth boundary.
    resp = await client.get(f"{EXPRESS_INTERNAL_URL}/api/documents/{document_id}/file/internal")
    if resp.status_code == 404:
        raise DocumentGone()
    resp.raise_for_status()
    return resp.content


async def _report_status(client: httpx.AsyncClient, document_id: str, status: str, **fields) -> None:
    body = {"status": status, **{k: v for k, v in fields.items() if v is not None}}
    for attempt in range(3):
        try:
            resp = await client.patch(
                f"{EXPRESS_INTERNAL_URL}/api/documents/{document_id}/status/internal", json=body
            )
            if resp.status_code == 404:
                raise DocumentGone()
            resp.raise_for_status()
            return
        except DocumentGone:
            raise
        except Exception as e:  # noqa: BLE001
            logger.warning("Status report for %s failed (attempt %d): %s", document_id, attempt + 1, type(e).__name__)
            await asyncio.sleep(1 + attempt * 2)
    logger.error("Giving up reporting status %s for %s", status, document_id)


def _extract_and_chunk(pdf_bytes: bytes) -> tuple[list[dict], list[dict]]:
    try:
        page_count = count_pages(pdf_bytes)
    except PdfUnreadableError:
        raise ProcessingError("This PDF couldn't be read. It may be damaged or password-protected.")
    if page_count > MAX_PAGES:
        raise ProcessingError(f"This PDF has {page_count} pages; the limit is {MAX_PAGES}.")

    try:
        pages = extract_pages(pdf_bytes)
    except PdfUnreadableError:
        raise ProcessingError("This PDF couldn't be read. It may be damaged or password-protected.")

    chunks = chunk_pages(pages)
    if not chunks:
        raise ProcessingError(
            "No extractable text found. This looks like a scanned or image-only PDF, and OCR is not supported."
        )
    return pages, chunks


def _embed_and_store(document_id: str, chunks: list[dict]) -> None:
    vectors = embed_texts([c["text"] for c in chunks])
    # Replace rather than append, so retrying a document never leaves duplicate chunks.
    delete_document_chunks(document_id)
    ids = upsert_chunks(document_id, chunks, vectors)
    # Report "ready" only once search can see the chunks, or the first question is wrongly refused.
    if ids and not wait_until_searchable(document_id, ids[-1], vectors[-1]):
        logger.warning("Chunks of %s not searchable after waiting; reporting ready anyway", document_id)


async def _process_document(document_id: str) -> None:
    async with _processing_slot, httpx.AsyncClient(headers=_INTERNAL_HEADERS, timeout=30) as client:
        try:
            pdf_bytes = await _fetch_pdf_bytes(client, document_id)
            pages, chunks = await run_in_threadpool(_extract_and_chunk, pdf_bytes)

            await _report_status(client, document_id, "embedding", pageCount=len(pages))
            await run_in_threadpool(_embed_and_store, document_id, chunks)

            scanned = sum(1 for p in pages if p["likely_scanned"])
            note = (
                f"{scanned} of {len(pages)} pages had no text layer (scanned images?) and were skipped."
                if scanned
                else None
            )
            await _report_status(client, document_id, "ready", pageCount=len(pages), note=note)
            logger.info("Document %s ready: %d pages, %d chunks", document_id, len(pages), len(chunks))
        except DocumentGone:
            # Deleted while we worked: don't leave its vectors behind.
            await run_in_threadpool(delete_document_chunks, document_id)
            logger.info("Document %s was deleted during processing; chunks removed", document_id)
        except ProcessingError as e:
            await _safe_fail(client, document_id, str(e))
        except Exception as e:  # noqa: BLE001
            logger.exception("Processing %s failed unexpectedly (%s)", document_id, type(e).__name__)
            await _safe_fail(client, document_id, "Processing failed unexpectedly. Try again.")


async def _safe_fail(client: httpx.AsyncClient, document_id: str, message: str) -> None:
    try:
        await _report_status(client, document_id, "failed", errorMessage=message)
    except DocumentGone:
        await run_in_threadpool(delete_document_chunks, document_id)


@router.post("/parse", status_code=202)
async def parse_document(req: ParseRequest, background_tasks: BackgroundTasks):
    # Processing runs after the response is sent, so Express (and the user's upload) never waits on
    # parsing and embedding. The frontend polls the document's status.
    background_tasks.add_task(_process_document, req.documentId)
    return {"accepted": True}
