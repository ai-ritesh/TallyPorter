from typing import Annotated

import pytest
from fastapi import Depends
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.core.security import BusinessContext, require_development_context
from app.main import create_app


@pytest.mark.parametrize(("environment", "token", "authorization", "status"), [
    ("development", "local-test-token", "Bearer local-test-token", 200),
    ("development", "local-test-token", "Bearer wrong-token", 401),
    ("development", "local-test-token", None, 401),
    ("development", None, "Bearer local-test-token", 401),
    ("test", "local-test-token", "Bearer local-test-token", 401),
    ("production", "local-test-token", "Bearer local-test-token", 401),
])
def test_development_auth_is_opt_in_and_uses_fixed_business_context(
    settings, environment, token, authorization, status
):
    app = create_app(settings.model_copy(update={
        "app_env": environment,
        "dev_auth_token": SecretStr(token) if token else None,
    }))

    @app.get("/api/v1/_test/auth")
    def read_context(
        context: Annotated[BusinessContext, Depends(require_development_context)],
    ) -> BusinessContext:
        return context

    headers = {"X-Business-ID": "biz_untrusted"}
    if authorization is not None:
        headers["Authorization"] = authorization

    with TestClient(app) as client:
        response = client.get("/api/v1/_test/auth?business_id=biz_untrusted", headers=headers)

    assert response.status_code == status
    if status == 200:
        assert response.json() == {"user_id": "usr_demo", "business_id": "biz_demo", "role": "owner"}
    else:
        assert response.headers["www-authenticate"] == "Bearer"
        assert response.json()["error"]["code"] == "unauthorized"
