"""Workspace dependencies. Ownership is derived solely from the hashed X-Workspace-Key header."""

from __future__ import annotations

import hashlib
import os
import re
import threading
import time
from collections import defaultdict, deque

from fastapi import Depends, Header, HTTPException, Request, status
from sqlalchemy.orm import Session

from . import models
from .config import RATE_LIMIT_ANALYZE, RATE_LIMIT_AUTH, RATE_LIMIT_GENERAL, RATE_LIMIT_GENERATE, RATE_LIMIT_WINDOW_SEC
from .db import get_db

_WORKSPACE_KEY_RE = re.compile(r"^[A-Za-z0-9._-]{16,128}$")

_hits: dict[str, deque[float]] = defaultdict(deque)
_hits_lock = threading.Lock()


def _trust_proxy_enabled() -> bool:
    return os.getenv("CANINESENSE_TRUST_PROXY", "0").strip().lower() in {"1", "true", "yes"}


def _client_ip(request: Request) -> str:
    # X-Forwarded-For is attacker-controlled unless a trusted reverse proxy sets it; honouring it by
    # default lets a client dodge rate limits by rotating the header.
    if _trust_proxy_enabled():
        forwarded = request.headers.get("x-forwarded-for", "")
        if forwarded:
            # Rightmost hop added by trusted proxy cannot be spoofed by client-prepended entries.
            rightmost = forwarded.split(",")[-1].strip()
            if rightmost:
                return rightmost[:80]
        for hdr in ("cf-connecting-ip", "x-real-ip"):
            val = request.headers.get(hdr, "").strip()
            if val:
                return val[:80]
    return request.client.host if request.client else "unknown"


def rate_limit(request: Request, bucket: str, limit: int) -> None:
    ip = _client_ip(request)
    key = f"{bucket}:{ip}"
    now = time.time()
    with _hits_lock:
        q = _hits[key]
        while q and now - q[0] > RATE_LIMIT_WINDOW_SEC:
            q.popleft()
        if len(q) >= limit:
            raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many requests. Please wait.")
        q.append(now)
        if len(_hits) > 5000:  # bound memory: drop idle keys
            for k in [k for k, v in _hits.items() if not v or now - v[-1] > RATE_LIMIT_WINDOW_SEC]:
                _hits.pop(k, None)


def limit_general(request: Request) -> None:
    rate_limit(request, "general", RATE_LIMIT_GENERAL)


def limit_auth(request: Request) -> None:
    rate_limit(request, "auth", RATE_LIMIT_AUTH)


def limit_analyze(request: Request) -> None:
    rate_limit(request, "analyze", RATE_LIMIT_ANALYZE)


def limit_generate(request: Request) -> None:
    rate_limit(request, "generate", RATE_LIMIT_GENERATE)


def get_workspace_id(
    request: Request,
    x_workspace_key: str | None = Header(default=None, alias="X-Workspace-Key"),
    x_user_id: str | None = Header(default=None, alias="X-User-Id"),
) -> str:
    """Validate X-Workspace-Key and return its SHA-256 derived workspace ID. Ignores X-User-Id."""
    _ = x_user_id  # explicitly discarded
    rate_limit(request, "general", RATE_LIMIT_GENERAL)
    raw = (x_workspace_key or "").strip()
    if not raw or not _WORKSPACE_KEY_RE.fullmatch(raw):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Valid X-Workspace-Key header is required",
        )
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:36]


def get_current_user(
    workspace_id: str = Depends(get_workspace_id),
    db: Session = Depends(get_db),
) -> models.User:
    """Resolve or auto-provision an anonymous device workspace record from the hashed X-Workspace-Key."""
    user = db.get(models.User, workspace_id)
    if user is None:
        user = models.User(
            id=workspace_id,
            email=f"ws-{workspace_id}@workspace.local",
            password_hash="!",
            name="Device Workspace",
        )
        db.add(user)
        try:
            db.commit()
            db.refresh(user)
        except Exception:
            db.rollback()
            user = db.get(models.User, workspace_id)
            if user is None:
                raise
    return user
