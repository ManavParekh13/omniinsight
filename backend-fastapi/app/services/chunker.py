from langchain_text_splitters import RecursiveCharacterTextSplitter
from app.config import CHUNK_SIZE, CHUNK_OVERLAP

# Rough chars-per-token approximation (~4 chars/token for English) since the splitter works on
# character length, not true token count. Good enough for chunk sizing purposes.
_splitter = RecursiveCharacterTextSplitter(
    chunk_size=CHUNK_SIZE * 4,
    chunk_overlap=CHUNK_OVERLAP * 4,
    separators=["\n\n", "\n", ". ", " ", ""],
)


def chunk_pages(pages: list[dict]) -> list[dict]:
    """
    Input: [{"page": int, "text": str}, ...]
    Output: [{"page": int, "chunk_index": int, "text": str}, ...]

    Chunking is done per-page (not across the whole document) specifically so every chunk keeps a
    single, unambiguous page number — that's what makes click-to-jump citations possible later.
    """
    chunks = []
    for page in pages:
        if not page["text"] or page.get("likely_scanned"):
            continue
        page_chunks = _splitter.split_text(page["text"])
        for idx, text in enumerate(page_chunks):
            chunks.append({"page": page["page"], "chunk_index": idx, "text": text})
    return chunks
