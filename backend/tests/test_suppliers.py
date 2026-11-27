from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.dependencies import get_db_session
from app.core.security import BusinessContext, require_development_context
from app.database.base import Base
from app.main import create_app
from app.modules.suppliers.models import Supplier


def test_supplier_create_list_and_tenant_isolation(supplier_client, contract):
    client, current, factory = supplier_client
    response = client.post("/api/v1/suppliers", json={
        "name": "Rahul", "phone": "123", "opening_balance": "12.30",
    })
    assert response.status_code == 201
    Draft202012Validator({
        "$ref": "#/components/schemas/SupplierResponse",
        "components": contract["components"],
    }).validate(response.json())
    assert response.json()["data"]["opening_balance"] == "12.30"

    with factory() as session:
        saved = session.get(Supplier, response.json()["data"]["id"])
        assert saved.business_id == "business_a"

    assert client.get("/api/v1/suppliers?search=rah&page=1&page_size=1").json()["meta"]["total"] == 1
    current["business_id"] = "business_b"
    assert client.get("/api/v1/suppliers").json()["data"]["items"] == []
    current["business_id"] = "business_a"
    assert len(client.get("/api/v1/suppliers").json()["data"]["items"]) == 1


@pytest.mark.parametrize("balance", ["NaN", "Infinity", "0.001", "1e30", "bad"])
def test_invalid_balance_does_not_create_supplier(supplier_client, balance):
    client, _, _ = supplier_client
    response = client.post("/api/v1/suppliers", json={"name": "Test", "opening_balance": balance})
    assert response.status_code == 400
    assert client.get("/api/v1/suppliers").json()["meta"]["total"] == 0


def test_supplier_routes_require_authentication(settings):
    with TestClient(create_app(settings)) as client:
        assert client.get("/api/v1/suppliers").status_code == 401


def test_supplier_edit_is_tenant_scoped_and_preserves_balance(supplier_client):
    client, current, _ = supplier_client
    supplier = client.post('/api/v1/suppliers', json={'name': 'Original', 'opening_balance': '42.00'}).json()['data']
    url = '/api/v1/suppliers/' + supplier['id']
    current['business_id'] = 'business_b'
    assert client.put(url, json={'name': 'Intruder', 'is_active': False}).status_code == 404
    current['business_id'] = 'business_a'
    response = client.put(url, json={'name': 'Updated', 'phone': '123', 'is_active': False})
    assert response.status_code == 200
    assert response.json()['data']['name'] == 'Updated'
    assert response.json()['data']['opening_balance'] == '42.00'
    assert response.json()['data']['is_active'] is False
