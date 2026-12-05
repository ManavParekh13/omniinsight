import io
import logging

import pdfplumber
from PyPDF2 import PdfReader

logger = logging.getLogger("omniinsight.parser")

# Fewer characters than this on a page means it's probably an image (scanned) with no text layer.
MIN_PAGE_CHARS = 20


class PdfUnreadableError(Exception):
    """Neither extractor could open the file (damaged, encrypted, or not really a PDF)."""


def _page(i: int, text: str | None) -> dict:
    text = (text or "").strip()
    return {"page": i + 1, "text": text, "likely_scanned": len(text) < MIN_PAGE_CHARS}


def count_pages(pdf_bytes: bytes) -> int:
    try:
        return len(PdfReader(io.BytesIO(pdf_bytes)).pages)
    except Exception as e:
        raise PdfUnreadableError() from e


def extract_pages(pdf_bytes: bytes) -> list[dict]:
    """
    Returns [{"page": int, "text": str, "likely_scanned": bool}]. Tries pdfplumber first (better
    layout handling) and falls back to PyPDF2 if plumber chokes on a malformed file.

    OCR is out of scope: pages without a text layer are flagged so the caller can skip them and
    tell the user.
    """
    try:
        pages = []
        with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
            for i, p in enumerate(pdf.pages):
                pages.append(_page(i, p.extract_text()))
                p.close()  # drop the page's parsed layout objects; keeps memory flat on long PDFs
        return pages
    except Exception as e:
        logger.warning("pdfplumber failed (%s); falling back to PyPDF2", type(e).__name__)

    try:
        reader = PdfReader(io.BytesIO(pdf_bytes))
        return [_page(i, p.extract_text()) for i, p in enumerate(reader.pages)]
    except Exception as e:
        raise PdfUnreadableError() from e
