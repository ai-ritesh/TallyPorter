from io import StringIO
from os import getenv
from pathlib import Path
from typing import Annotated

import pytest
from alembic import command
from alembic.config import Config
from fastapi import Depends
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.dependencies import get_db_session
from app.core.config import Settings
from app.main import create_app

ALEMBIC_INI = Path(__file__).resolve().parents[1] / "alembic.ini"


def test_alembic_generates_postgres_baseline_sql():
    sql = StringIO()
    command.upgrade(Config(ALEMBIC_INI, output_buffer=sql), "head", sql=True)

    assert "CREATE TABLE alembic_version" in sql.getvalue()
    assert "0001_phase1_baseline" in sql.getvalue()
    assert "COMMIT;" in sql.getvalue()


def test_postgres_migration_and_session(settings, monkeypatch):
    database_url = getenv("TALLYPORTER_TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("Set TALLYPORTER_TEST_DATABASE_URL to a disposable PostgreSQL database")

    monkeypatch.setenv("DATABASE_URL", database_url)
    config = Config(ALEMBIC_INI)
    command.upgrade(config, "head")

    app = create_app(Settings(
        _env_file=None,
        app_env=settings.app_env,
        database_url=database_url,
        cors_origins=[],
        dev_auth_token=None,
        log_level=settings.log_level,
    ))

    @app.get("/api/v1/_test/database")
    def read_database(session: Annotated[Session, Depends(get_db_session)]) -> dict[str, str]:
        revision = session.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
        return {"revision": revision}

    try:
        with TestClient(app) as client:
            response = client.get("/api/v1/_test/database")
        assert response.status_code == 200
        assert response.json() == {"revision": "0017_sale_payment_status"}
    finally:
        command.downgrade(config, "base")
