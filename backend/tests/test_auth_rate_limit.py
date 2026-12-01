import pytest
from fastapi import HTTPException, Request
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import Session

from app.modules.auth.models import AuthRateLimit
from app.modules.auth.rate_limit import enforce_auth_limit
from app.modules.auth.router import Login, login


def request(peer="192.0.2.10", forwarded="198.51.100.1"):
    return Request({"type": "http", "client": (peer, 1234),
                    "headers": [(b"x-forwarded-for", forwarded.encode())]})


@pytest.fixture
def engine(tmp_path, monkeypatch):
    database = create_engine(f"sqlite:///{tmp_path / 'auth.db'}")
    AuthRateLimit.__table__.create(database)
    monkeypatch.setattr("app.modules.auth.rate_limit.time.time", lambda: 1800)
    yield database
    database.dispose()


def test_account_limit_survives_new_sessions_and_failed_request_rollbacks(engine):
    for _ in range(10):
        with Session(engine) as session:
            enforce_auth_limit(session, request(), "login", " Owner@Example.com ")
            session.rollback()
    with Session(engine) as session:
        with pytest.raises(HTTPException) as exc:
            enforce_auth_limit(session, request("192.0.2.20"), "login", "owner@example.com")
        assert exc.value.status_code == 429
        assert exc.value.headers["Retry-After"] == "900"
        # Another account at another address can still log in.
        enforce_auth_limit(session, request("192.0.2.30"), "login", "other@example.com")


def test_forwarded_header_cannot_reset_peer_budget_and_hash_is_not_called(engine, monkeypatch):
    for i in range(5):
        with Session(engine) as session:
            enforce_auth_limit(session, request(forwarded=f"198.51.100.{i}"), "register", f"{i}@example.com")
    with Session(engine) as session:
        with pytest.raises(HTTPException) as exc:
            enforce_auth_limit(session, request(forwarded="203.0.113.8"), "register", "next@example.com")
        assert exc.value.status_code == 429
    # A saturated login budget is rejected before user lookup/hash verification.
    with Session(engine) as session:
        for _ in range(10):
            enforce_auth_limit(session, request(), "login", "test@example.com")
        monkeypatch.setattr("app.modules.auth.router.verify_password", lambda *args: pytest.fail("hash verifier reached"))
        with pytest.raises(HTTPException) as exc:
            login(Login(email="test@example.com", password="guess"), session, request())
        assert exc.value.status_code == 429


def test_window_expiry_cleans_counters_and_restores_access(engine, monkeypatch):
    with Session(engine) as session:
        for _ in range(5):
            enforce_auth_limit(session, request(), "sales-register", "test@example.com")
        monkeypatch.setattr("app.modules.auth.rate_limit.time.time", lambda: 2700)
        enforce_auth_limit(session, request(), "sales-register", "test@example.com")
        assert session.scalar(select(func.count()).select_from(AuthRateLimit)) == 1
        assert session.scalar(select(AuthRateLimit.attempts)) == 1
