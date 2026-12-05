from app.services import vector_store


class FakeClock:
    def __init__(self):
        self.now = 0.0

    def __call__(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds


def test_waits_until_the_new_chunk_is_searchable(monkeypatch):
    # The search index lags behind inserts: the first two searches miss the new chunk.
    responses = [[], [{"_id": "old-chunk"}], [{"_id": "old-chunk"}, {"_id": "new-chunk"}]]
    calls = []

    def search(doc_id, vec, k):
        calls.append(doc_id)
        return responses[min(len(calls) - 1, len(responses) - 1)]

    monkeypatch.setattr(vector_store, "similarity_search", search)
    clock = FakeClock()
    ok = vector_store.wait_until_searchable("doc1", "new-chunk", [0.0] * 384, clock=clock, sleep=clock.sleep)
    assert ok is True
    assert calls == ["doc1", "doc1", "doc1"]


def test_gives_up_after_the_timeout(monkeypatch):
    monkeypatch.setattr(vector_store, "similarity_search", lambda doc_id, vec, k: [])
    clock = FakeClock()
    ok = vector_store.wait_until_searchable(
        "doc1", "new-chunk", [0.0] * 384, timeout_s=5, interval_s=0.5, clock=clock, sleep=clock.sleep
    )
    assert ok is False
    assert clock.now == 5.0
