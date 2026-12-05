import json
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from main import app
from app.routers import query as query_router
from app.services import llm
from conftest import INTERNAL

client = TestClient(app)  # not used as a context manager, so the startup index check doesn't run


@pytest.fixture
def retrieval(monkeypatch):
    """Replaces the embedding model, vector search and chunk fetch with fakes."""
    calls = {"fetched": None}
    hits = []

    monkeypatch.setattr(query_router, "embed_query", lambda q: [0.0] * 384)
    monkeypatch.setattr(query_router, "similarity_search", lambda doc_id, vec: [dict(h) for h in hits])

    def fetch(ids):
        calls["fetched"] = list(ids)
        return {i: f"full text of {i}" for i in ids}

    monkeypatch.setattr(query_router, "fetch_chunk_texts", fetch)
    fake_llm = MagicMock()
    fake_llm.chat.completions.create.return_value = iter([])
    monkeypatch.setattr(llm, "_client", fake_llm)
    return hits, calls, fake_llm


def post_query(question="What was the budget?", headers=INTERNAL):
    return client.post("/query", json={"documentId": "doc1", "question": question}, headers=headers)


def test_routes_require_the_internal_secret():
    assert post_query(headers={}).status_code == 401
    assert post_query(headers={"x-internal-secret": "wrong"}).status_code == 401
    assert client.post("/parse", json={"documentId": "d"}).status_code == 401
    assert client.delete("/documents/d/chunks").status_code == 401


def test_health_is_public_and_docs_are_off(monkeypatch):
    import main

    monkeypatch.setattr(main, "check_vector_index", lambda: {"ok": True, "problems": []})
    main._index_status["checked_at"] = None
    assert client.get("/health").json()["status"] == "ok"
    assert client.get("/docs").status_code == 404


# Regression: "never checked" was 0, and monotonic() is time since boot, so on a host up for under
# a minute /health served the stale startup result instead of checking.
def test_health_checks_the_index_on_a_freshly_booted_host(monkeypatch):
    import main

    monkeypatch.setattr(main.time, "monotonic", lambda: 5.0)
    monkeypatch.setattr(main, "check_vector_index", lambda: {"ok": True, "problems": []})
    main._index_status.update(ok=False, checked_at=None)
    assert client.get("/health").json()["status"] == "ok"


# Regression (bug #8): search returned full chunk text for every hit.
def test_full_text_is_fetched_only_for_chunks_sent_to_the_llm(retrieval):
    hits, calls, fake_llm = retrieval
    hits.extend(
        [
            {"_id": "a", "page": 4, "score": 0.80, "snippet": "Budget..."},
            {"_id": "b", "page": 2, "score": 0.75, "snippet": "Members..."},
            {"_id": "c", "page": 5, "score": 0.60, "snippet": "Plans..."},  # outside the margin
        ]
    )
    res = post_query()
    assert res.status_code == 200
    assert calls["fetched"] == ["a", "b"]

    sources = json.loads(res.text.splitlines()[0])
    assert [c["page"] for c in sources["chunks"]] == [4, 2]
    assert sources["chunks"][0]["text"] == "Budget..."  # the snippet, not the full text
    prompt = fake_llm.chat.completions.create.call_args.kwargs["messages"][1]["content"]
    assert "full text of a" in prompt and "full text of c" not in prompt


def test_low_scores_are_refused_without_fetching_text_or_calling_the_llm(retrieval):
    hits, calls, fake_llm = retrieval
    hits.append({"_id": "x", "page": 1, "score": 0.49, "snippet": "..."})
    res = post_query("Who won the World Cup?")
    lines = [json.loads(line) for line in res.text.splitlines()]
    assert lines[0] == {"type": "sources", "chunks": []}
    assert lines[1]["content"] == llm.REFUSAL
    assert calls["fetched"] == []
    fake_llm.chat.completions.create.assert_not_called()


def test_question_length_is_validated(retrieval):
    assert post_query("x" * 1001).status_code == 422
    assert post_query("").status_code == 422


def test_delete_chunks(monkeypatch):
    monkeypatch.setattr(query_router, "delete_document_chunks", lambda doc_id: 7)
    res = client.delete("/documents/doc1/chunks", headers=INTERNAL)
    assert res.json() == {"deleted": 7}
