import os
from dotenv import load_dotenv

load_dotenv()


def _required(name: str) -> str:
    value = os.environ.get(name)
    if not value:
        raise RuntimeError(f"Missing required environment variable {name} (see .env.example)")
    return value


MONGO_URI = _required("MONGO_URI")
MONGO_DB_NAME = os.environ.get("MONGO_DB_NAME", "omniinsight")
GROQ_API_KEY = _required("GROQ_API_KEY")
GROQ_MODEL = os.environ.get("GROQ_MODEL", "openai/gpt-oss-20b")
GROQ_TIMEOUT_SECONDS = float(os.environ.get("GROQ_TIMEOUT_SECONDS", 30))
# Reasoning models (gpt-oss) think before answering, and those tokens count against
# GROQ_MAX_TOKENS: at the default effort they used up all 700 and the answer came back empty.
# Set GROQ_REASONING_EFFORT to "" for models that don't accept the parameter.
GROQ_REASONING_EFFORT = os.environ.get("GROQ_REASONING_EFFORT", "low")
GROQ_MAX_TOKENS = int(os.environ.get("GROQ_MAX_TOKENS", 1500))
# A fastembed model id. Changing it to a model with a different output size requires changing
# numDimensions in the Atlas vector index (384 here) and re-processing every document.
EMBEDDING_MODEL_NAME = os.environ.get("EMBEDDING_MODEL_NAME", "sentence-transformers/all-MiniLM-L6-v2")
VECTOR_INDEX_NAME = os.environ.get("VECTOR_INDEX_NAME", "chunk_vector_index")
CHUNK_SIZE = int(os.environ.get("CHUNK_SIZE", 800))       # tokens, approx
CHUNK_OVERLAP = int(os.environ.get("CHUNK_OVERLAP", 100))
TOP_K = int(os.environ.get("TOP_K", 4))

# Atlas reports cosine similarity normalised to 0..1 as (1 + cosine) / 2, so unrelated text still
# scores around 0.5. Chunks below this are dropped; if none remain, the question is refused without
# calling the LLM. It is a coarse pre-filter (see README, "Relevance threshold"), not the only guard:
# the system prompt also tells the model to say when the document doesn't contain the answer.
MIN_RELEVANCE_SCORE = float(os.environ.get("MIN_RELEVANCE_SCORE", 0.52))
# Chunks scoring more than this below the best hit are dropped too: they're rarely about the
# question and only add noise to the prompt and the "retrieved from" list.
RELEVANCE_MARGIN = float(os.environ.get("RELEVANCE_MARGIN", 0.1))

# Measured in a 512MB container: a 150-page text PDF peaks at ~445MB. Larger files risk running a
# free-tier instance out of memory, so they're rejected with a clear message. Raise on bigger hosts.
MAX_PAGES = int(os.environ.get("MAX_PAGES", 150))

EXPRESS_INTERNAL_URL = os.environ.get("EXPRESS_INTERNAL_URL", "http://localhost:5000")
INTERNAL_API_SECRET = _required("INTERNAL_API_SECRET")
