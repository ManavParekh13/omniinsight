import time

from pymongo import MongoClient
from app.config import MONGO_URI, MONGO_DB_NAME, VECTOR_INDEX_NAME, TOP_K

_client = MongoClient(MONGO_URI)
_db = _client[MONGO_DB_NAME]
chunks_collection = _db["chunks"]

"""
Atlas Vector Search index (create this once via Atlas UI or the API — not something the app
creates at runtime):

{
  "fields": [
    { "type": "vector", "path": "embedding", "numDimensions": 384, "similarity": "cosine" },
    { "type": "filter", "path": "document_id" }
  ]
}

384 dimensions matches all-MiniLM-L6-v2's output size — this MUST be updated if the embedding
model is ever swapped for one with a different output dimension.
"""


EXPECTED_DIMENSIONS = 384


def check_vector_index() -> dict:
    """
    Verifies the Atlas Vector Search index exists, is queryable and has the expected shape.

    Without this, a missing or still-building index makes $vectorSearch return an empty list with
    no error, which looks exactly like "the document has no relevant content".
    Returns {"ok": bool, "problems": [str, ...]}.
    """
    problems = []
    try:
        indexes = list(chunks_collection.list_search_indexes(VECTOR_INDEX_NAME))
    except Exception as e:  # e.g. a local mongod without Atlas Search, or bad credentials
        return {"ok": False, "problems": [f"Could not list search indexes on 'chunks': {e}"]}

    if not indexes:
        return {
            "ok": False,
            "problems": [
                f"Atlas Vector Search index '{VECTOR_INDEX_NAME}' not found on collection "
                f"'{MONGO_DB_NAME}.chunks'. Create it in Atlas (see README)."
            ],
        }

    index = indexes[0]
    if index.get("type") not in (None, "vectorSearch"):
        problems.append(f"Index '{VECTOR_INDEX_NAME}' is type '{index.get('type')}', expected 'vectorSearch'.")
    if not index.get("queryable", False):
        problems.append(f"Index '{VECTOR_INDEX_NAME}' is not queryable yet (status: {index.get('status')}).")

    fields = (index.get("latestDefinition") or {}).get("fields", [])
    vector = next((f for f in fields if f.get("type") == "vector"), None)
    if not vector or vector.get("path") != "embedding":
        problems.append("Index has no vector field on path 'embedding'.")
    elif vector.get("numDimensions") != EXPECTED_DIMENSIONS:
        problems.append(f"Vector field has numDimensions={vector.get('numDimensions')}, expected {EXPECTED_DIMENSIONS}.")
    if not any(f.get("type") == "filter" and f.get("path") == "document_id" for f in fields):
        problems.append("Index has no filter field on path 'document_id'.")

    return {"ok": not problems, "problems": problems}


def upsert_chunks(document_id: str, chunks: list[dict], vectors: list[list[float]]) -> list:
    """Inserts the chunks and returns their ids, in insertion order."""
    docs = [
        {
            "document_id": document_id,
            "page": c["page"],
            "chunk_index": c["chunk_index"],
            "text": c["text"],
            "embedding": vec,
        }
        for c, vec in zip(chunks, vectors)
    ]
    if not docs:
        return []
    return list(chunks_collection.insert_many(docs).inserted_ids)


def wait_until_searchable(document_id: str, chunk_id, vector: list[float], timeout_s: float = 60,
                          interval_s: float = 0.5, clock=time.monotonic, sleep=time.sleep) -> bool:
    """
    Atlas Search indexes new chunks asynchronously (it tails the oplog), so for a moment after
    insert_many a $vectorSearch can return nothing and every question is refused. Wait until the
    given chunk (pass the last one inserted) shows up in a search for its own vector. Returns False
    on timeout; the chunks still become searchable shortly after.
    """
    deadline = clock() + timeout_s
    while True:
        hits = similarity_search(document_id, vector, k=10)
        if any(h["_id"] == chunk_id for h in hits):
            return True
        if clock() >= deadline:
            return False
        sleep(interval_s)


SNIPPET_CHARS = 200


def similarity_search(document_id: str, query_vector: list[float], k: int = TOP_K) -> list[dict]:
    """
    Returns the top-k chunks as {"_id", "page", "score", "snippet"}: no full text. Chunks are up to
    ~3,200 characters, and most callers only need the snippet; use fetch_chunk_texts() for the ones
    that actually go into the prompt.
    """
    pipeline = [
        {
            "$vectorSearch": {
                "index": VECTOR_INDEX_NAME,
                "path": "embedding",
                "queryVector": query_vector,
                # Approximate search with a document filter: too few candidates and the best chunk
                # of a long document can be missed. 200 is still cheap for a single document.
                "numCandidates": max(k * 50, 200),
                "limit": k,
                "filter": {"document_id": document_id},
            }
        },
        {
            "$project": {
                "_id": 1,
                "page": 1,
                "snippet": {"$substrCP": ["$text", 0, SNIPPET_CHARS]},
                "score": {"$meta": "vectorSearchScore"},
            }
        },
    ]
    return list(chunks_collection.aggregate(pipeline))


def fetch_chunk_texts(chunk_ids: list) -> dict:
    """Full text for the given chunk ids, as {id: text}."""
    if not chunk_ids:
        return {}
    cursor = chunks_collection.find({"_id": {"$in": list(chunk_ids)}}, {"text": 1})
    return {doc["_id"]: doc["text"] for doc in cursor}


def delete_document_chunks(document_id: str) -> int:
    return chunks_collection.delete_many({"document_id": document_id}).deleted_count
