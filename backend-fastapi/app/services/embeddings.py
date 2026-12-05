import os
from functools import lru_cache

from fastembed import TextEmbedding

from app.config import EMBEDDING_MODEL_NAME

# all-MiniLM-L6-v2 (384 dimensions) run through ONNX Runtime via fastembed rather than
# sentence-transformers + PyTorch. Same weights and identical vectors (cosine 1.0 in our check),
# but the service idles at a fraction of the memory, which is what lets it fit a 512MB free-tier
# instance. See README → "Memory on the free tier".


@lru_cache(maxsize=1)
def _get_model() -> TextEmbedding:
    return TextEmbedding(
        EMBEDDING_MODEL_NAME,
        cache_dir=os.environ.get("EMBEDDING_CACHE_DIR") or None,
        threads=1,
    )


def warm_up() -> None:
    """Load the model at startup, so the first upload after a cold start doesn't pay for it."""
    _get_model()


def embed_texts(texts: list[str]) -> list[list[float]]:
    # Vectors come back L2-normalised, which the cosine index expects. Small batches keep peak
    # memory low.
    return [vec.tolist() for vec in _get_model().embed(texts, batch_size=16)]


def embed_query(text: str) -> list[float]:
    return embed_texts([text])[0]
