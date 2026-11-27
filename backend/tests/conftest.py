from pathlib import Path

import pytest
import yaml

from app.core.config import Settings


@pytest.fixture
def settings() -> Settings:
    return Settings(
        _env_file=None,
        app_env="test",
        database_url=None,
        cors_origins=["http://localhost:5173"],
        dev_auth_token=None,
        log_level="INFO",
    )


@pytest.fixture(scope="session")
def contract() -> dict:
    path = Path(__file__).resolve().parents[2] / "contracts" / "openapi.yaml"
    return yaml.safe_load(path.read_text(encoding="utf-8"))

from collections.abc import Iterator
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool
from app.api.dependencies import get_db_session
from app.core.security import BusinessContext, require_development_context
from app.database.base import Base
from app.main import create_app

@pytest.fixture
def supplier_client(settings):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    factory = sessionmaker(engine, expire_on_commit=False)
    app = create_app(settings)
    current = {"business_id": "business_a"}

    def database() -> Iterator[Session]:
        with factory() as session:
            yield session

    def context() -> BusinessContext:
        return BusinessContext(user_id="user", business_id=current["business_id"])

    app.dependency_overrides[get_db_session] = database
    app.dependency_overrides[require_development_context] = context
    with TestClient(app) as client:
        yield client, current, factory
    engine.dispose()


