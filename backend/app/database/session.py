from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings


def require_database_url(settings: Settings) -> str:
    if settings.database_url is None:
        raise RuntimeError("Set DATABASE_URL to connect to PostgreSQL")
    return settings.database_url.get_secret_value()


def create_database_engine(settings: Settings) -> Engine:
    return create_engine(
        require_database_url(settings),
        pool_pre_ping=True,
        hide_parameters=True,
    )


def create_session_factory(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(bind=engine, expire_on_commit=False)
