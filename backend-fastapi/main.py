import logging
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.concurrency import run_in_threadpool

from app.routers import parse, query
from app.services.embeddings import warm_up
from app.services.vector_store import check_vector_index

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("omniinsight")


@asynccontextmanager
async def lifespan(app: FastAPI):
    result = check_vector_index()
    if result["ok"]:
        logger.info("Vector index check passed")
    else:
        # Don't crash: the index can take a minute to build after creation. /health reports it.
        for problem in result["problems"]:
            logger.error("Vector index check failed: %s", problem)
    await run_in_threadpool(warm_up)
    logger.info("Embedding model loaded")
    yield


# Only Express calls this service; browsers never do. So there is deliberately no CORS middleware
# (cross-origin browser requests are refused by default), every route except /health requires the
# shared secret, and the interactive docs are off.
app = FastAPI(title="OmniInsight AI Service", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

app.include_router(parse.router)
app.include_router(query.router)


_index_status = {"ok": False, "checked_at": None}  # None = never checked


@app.get("/health")
def health():
    # Hosts poll this often; re-check the index at most once a minute.
    # monotonic() counts from boot, so 0 is not a safe "never" value on a freshly started host.
    checked_at = _index_status["checked_at"]
    if checked_at is None or time.monotonic() - checked_at > 60:
        _index_status.update(ok=check_vector_index()["ok"], checked_at=time.monotonic())
    return {"status": "ok" if _index_status["ok"] else "degraded", "vectorIndex": {"ok": _index_status["ok"]}}
