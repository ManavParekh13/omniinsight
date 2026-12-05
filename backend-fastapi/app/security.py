import hmac

from fastapi import Header, HTTPException

from app.config import INTERNAL_API_SECRET


def require_internal_secret(x_internal_secret: str | None = Header(default=None)) -> None:
    """Every route except /health is for Express only. hmac.compare_digest is constant-time."""
    if not x_internal_secret or not hmac.compare_digest(
        x_internal_secret.encode("utf-8"), INTERNAL_API_SECRET.encode("utf-8")
    ):
        raise HTTPException(status_code=401, detail="Unauthorized internal request")
