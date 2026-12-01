"""Database-backed request budgets shared by all API instances."""

import hashlib
import time

from fastapi import HTTPException, Request
from sqlalchemy import case, delete
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.modules.auth.models import AuthRateLimit

WINDOW_SECONDS = 15 * 60


def enforce_auth_limit(session: Session, request: Request, operation: str, email: str) -> None:
    now = int(time.time())
    window = now // WINDOW_SECONDS
    expires_at = (window + 1) * WINDOW_SECONDS
    # Use the ASGI peer supplied by the server. Never trust client-supplied
    # X-Forwarded-For here; proxy trust must be configured at the hosting layer.
    peer = request.client.host if request.client else "unknown"
    limits = [("peer", peer, 30 if operation == "login" else 5)]
    if operation == "login":
        limits.append(("account", email.strip().casefold(), 10))
    insert = sqlite_insert if session.get_bind().dialect.name == "sqlite" else postgres_insert
    session.execute(delete(AuthRateLimit).where(AuthRateLimit.expires_at <= now))
    blocked = False
    for scope, subject, limit in limits:
        key = hashlib.sha256(f"{operation}:{scope}:{subject}:{window}".encode()).hexdigest()
        statement = insert(AuthRateLimit).values(key=key, attempts=1, expires_at=expires_at)
        statement = statement.on_conflict_do_update(
            index_elements=[AuthRateLimit.key],
            set_={"attempts": case(
                (AuthRateLimit.attempts <= limit, AuthRateLimit.attempts + 1),
                else_=limit + 1,
            )},
        ).returning(AuthRateLimit.attempts)
        attempts = session.execute(statement).scalar_one()
        if attempts > limit:
            blocked = True
            break
    # Failed authentication rolls its own transaction back; the budget must
    # survive that rollback. Call before any other writes or password hashing.
    session.commit()
    if blocked:
        raise HTTPException(
            status_code=429,
            detail="Too many authentication attempts. Please try again later.",
            headers={"Retry-After": str(expires_at - now)},
        )
