import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from app.main import create_app

HEALTH_PATH = "/api/v1/health"


def test_health_matches_contract_without_a_database(settings, contract):
    with TestClient(create_app(settings)) as client:
        response = client.get(HEALTH_PATH)
        spec = client.get("/api/v1/openapi.json").json()

    operation = contract["paths"][HEALTH_PATH]["get"]
    assert response.status_code == 200
    response_contract = operation["responses"]["200"]["content"]["application/json"]
    Draft202012Validator(
        {"components": contract["components"], **response_contract["schema"]}
    ).validate(response.json())
    assert response.json() == response_contract["example"]

    assert HEALTH_PATH in spec["paths"]
    generated_operation = spec["paths"][HEALTH_PATH]["get"]
    for field in ("operationId", "summary", "tags", "security"):
        assert generated_operation[field] == operation[field]
    generated_response = generated_operation["responses"]["200"]
    assert generated_response["description"] == operation["responses"]["200"]["description"]


@pytest.mark.parametrize(("method", "path", "status"), [
    ("GET", "/health", 404),
    ("POST", HEALTH_PATH, 405),
    ("GET", "/api/v1/nonexistent", 404),
])
def test_http_errors_use_the_shared_envelope(settings, contract, method, path, status):
    with TestClient(create_app(settings)) as client:
        response = client.request(method, path)

    assert response.status_code == status
    Draft202012Validator({
        "$ref": "#/components/schemas/ErrorEnvelope",
        "components": contract["components"],
    }).validate(response.json())
    assert response.json()["error"]["details"] == []


@pytest.mark.parametrize(("origin", "status"), [
    ("http://localhost:5173", 200),
    ("https://unlisted.example", 400),
])
def test_cors_preflight_uses_configured_origins(settings, origin, status):
    with TestClient(create_app(settings)) as client:
        response = client.options(HEALTH_PATH, headers={
            "Origin": origin,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization",
        })

    assert response.status_code == status
    assert response.headers.get("access-control-allow-origin") == (
        origin if status == 200 else None
    )
