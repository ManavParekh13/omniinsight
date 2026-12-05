import pytest

from app.routers.parse import ProcessingError, _extract_and_chunk
from app.services.chunker import chunk_pages
from app.services.parser import PdfUnreadableError, extract_pages


def test_chunks_keep_their_page_numbers():
    long_text = " ".join(f"Sentence {i} about the budget." for i in range(800))  # several chunks
    pages = [
        {"page": 1, "text": "Intro page with enough text to count.", "likely_scanned": False},
        {"page": 2, "text": long_text, "likely_scanned": False},
        {"page": 3, "text": "Closing page with enough text to count.", "likely_scanned": False},
    ]
    chunks = chunk_pages(pages)

    assert {c["page"] for c in chunks} == {1, 2, 3}
    page2 = [c for c in chunks if c["page"] == 2]
    assert len(page2) > 1, "a long page should split into several chunks"
    assert [c["chunk_index"] for c in page2] == list(range(len(page2)))
    # No chunk mixes text from two pages.
    assert all("Intro" not in c["text"] for c in page2)


def test_scanned_and_empty_pages_are_skipped():
    pages = [
        {"page": 1, "text": "", "likely_scanned": True},
        {"page": 2, "text": "Real text on the second page here.", "likely_scanned": False},
    ]
    assert [c["page"] for c in chunk_pages(pages)] == [2]


def test_extract_pages_flags_pages_without_text(make_pdf):
    pdf = make_pdf(["First page has a real text layer.", "", "Third page also has some text."])
    pages = extract_pages(pdf)
    assert [p["page"] for p in pages] == [1, 2, 3]
    assert [p["likely_scanned"] for p in pages] == [False, True, False]
    assert "real text layer" in pages[0]["text"]


def test_unreadable_bytes_raise_a_clear_error():
    with pytest.raises(PdfUnreadableError):
        extract_pages(b"%PDF-1.4 this is not really a pdf")


def test_image_only_pdf_fails_with_the_ocr_message(make_pdf):
    with pytest.raises(ProcessingError, match="OCR is not supported"):
        _extract_and_chunk(make_pdf(["", ""]))


def test_too_many_pages_is_rejected(make_pdf):
    with pytest.raises(ProcessingError, match="limit is 10"):
        _extract_and_chunk(make_pdf(["text on page"] * 11))


def test_damaged_pdf_is_reported_as_unreadable():
    with pytest.raises(ProcessingError, match="couldn't be read"):
        _extract_and_chunk(b"%PDF-1.7\n garbage garbage")


def test_mixed_pdf_keeps_text_pages(make_pdf):
    pages, chunks = _extract_and_chunk(make_pdf(["Budget was $1.84 million this year.", ""]))
    assert len(pages) == 2
    assert [c["page"] for c in chunks] == [1]
