from fastapi import APIRouter, Depends
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.security import require_internal_secret
from app.services.embeddings import embed_query
from app.services.vector_store import similarity_search, fetch_chunk_texts, delete_document_chunks
from app.services.llm import stream_answer, relevant_chunks

router = APIRouter(dependencies=[Depends(require_internal_secret)])


class QueryRequest(BaseModel):
    documentId: str = Field(min_length=1, max_length=64)
    question: str = Field(min_length=1, max_length=1000)


def _retrieve(document_id: str, question: str) -> list[dict]:
    hits = relevant_chunks(similarity_search(document_id, embed_query(question)))
    # Full chunk text is loaded only for the chunks that go into the prompt.
    texts = fetch_chunk_texts([h["_id"] for h in hits])
    for h in hits:
        h["text"] = texts.get(h["_id"], h["snippet"])
    return hits


@router.post("/query")
async def query_document(req: QueryRequest):
    # Embedding and the Mongo calls are blocking; run them off the event loop. The sync generator
    # given to StreamingResponse is iterated in a thread pool by Starlette too.
    chunks = await run_in_threadpool(_retrieve, req.documentId, req.question)
    return StreamingResponse(stream_answer(req.question, chunks), media_type="application/x-ndjson")


@router.delete("/documents/{document_id}/chunks")
async def delete_chunks(document_id: str):
    deleted = await run_in_threadpool(delete_document_chunks, document_id)
    return {"deleted": deleted}
