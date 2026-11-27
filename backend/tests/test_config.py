import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_settings_load_dotenv_and_parse_cors(monkeypatch, tmp_path):
    monkeypatch.delenv("APP_ENV", raising=False)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    env_file = tmp_path / ".env"
    env_file.write_text(
        "APP_ENV=development\n"
        "DATABASE_URL=postgresql+psycopg://dbuser:test-password@localhost/tallyporter\n"
        "CORS_ORIGINS=http://localhost:5173, http://localhost:3000\n",
        encoding="utf-8",
    )
    settings = Settings(_env_file=env_file)

    assert settings.app_env == "development"
    assert settings.cors_origins == ["http://localhost:5173", "http://localhost:3000"]
    assert "test-password" not in repr(settings)


def test_settings_reject_other_database_drivers():
    with pytest.raises(ValidationError, match=r"must use postgresql\+psycopg"):
        Settings(_env_file=None, database_url="sqlite:///tallyporter.db")
