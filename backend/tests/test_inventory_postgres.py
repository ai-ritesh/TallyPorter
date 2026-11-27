from concurrent.futures import ThreadPoolExecutor
from os import getenv
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from alembic import command
from alembic.config import Config
from pathlib import Path
from pydantic import SecretStr
from sqlalchemy import create_engine, delete, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.security import BusinessContext, require_development_context
from app.main import create_app
from app.modules.inventory.models import IdempotencyRecord, StockMovement
from app.modules.expenses.models import Expense
from app.modules.products.models import Product
from app.modules.suppliers.models import Supplier
from app.modules.transactions.models import Transaction, TransactionItem, RefundRequest


@pytest.fixture
def postgres_client(monkeypatch):
    url = getenv("TALLYPORTER_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set TALLYPORTER_TEST_DATABASE_URL to a migrated disposable PostgreSQL database")
    monkeypatch.setenv("DATABASE_URL", url)
    command.upgrade(Config(Path(__file__).resolve().parents[1] / "alembic.ini"), "head")
    settings = Settings(
        _env_file=None, app_env="development", database_url=url,
        dev_auth_token=SecretStr("test-token"), cors_origins=[],
    )
    engine = create_engine(url)
    business_id = f"test_{uuid4().hex}"
    app = create_app(settings)
    app.dependency_overrides[require_development_context] = lambda: BusinessContext("test_user", business_id)
    with TestClient(app) as client:
        client.headers["Authorization"] = "Bearer test-token"
        yield client, engine
    with Session(engine) as session:
        session.execute(delete(RefundRequest).where(RefundRequest.business_id == business_id))
        session.execute(delete(Expense).where(Expense.business_id == business_id))
        session.execute(delete(TransactionItem).where(TransactionItem.business_id == business_id))
        session.execute(delete(Transaction).where(Transaction.business_id == business_id))
        session.execute(delete(Supplier).where(Supplier.business_id == business_id))
        session.execute(delete(StockMovement).where(StockMovement.business_id == business_id))
        session.execute(delete(IdempotencyRecord).where(IdempotencyRecord.business_id == business_id))
        session.execute(delete(Product).where(Product.business_id == business_id))
        session.commit()
    engine.dispose()


def test_adjustment_replay_conflict_and_rollback(postgres_client):
    client, engine = postgres_client
    product = client.post("/api/v1/products", json={
        "name": "Rice", "unit": "kg", "selling_price": "5.00", "reorder_level": "1.000",
    }).json()["data"]
    payload = {"product_id": product["id"], "quantity_delta": "2.000", "reason": "Stock count"}
    headers = {"Idempotency-Key": "adjustment-001"}

    first = client.post("/api/v1/inventory/adjustments", json=payload, headers=headers)
    second = client.post("/api/v1/inventory/adjustments", json=payload, headers=headers)
    assert first.status_code == second.status_code == 201
    assert first.json() == second.json()
    assert client.get(f"/api/v1/products/{product['id']}").json()["data"]["current_stock"] == "2.000"
    conflict = client.post("/api/v1/inventory/adjustments", json={**payload, "quantity_delta": "3"}, headers=headers)
    assert conflict.status_code == 409

    rejected = client.post(
        "/api/v1/inventory/adjustments",
        json={**payload, "quantity_delta": "-3"},
        headers={"Idempotency-Key": "adjustment-002"},
    )
    assert rejected.status_code == 400
    with Session(engine) as session:
        assert len(session.scalars(select(StockMovement).where(StockMovement.product_id == product["id"])).all()) == 1
        assert session.scalar(select(IdempotencyRecord).where(IdempotencyRecord.key == "adjustment-002")) is None


def test_refund_request_replay_and_scope(postgres_client):
    from datetime import UTC, datetime
    from decimal import Decimal
    client, engine = postgres_client
    product = client.post('/api/v1/products', json={'name': 'Rice', 'unit': 'kg', 'selling_price': '5.00', 'reorder_level': '0'}).json()['data']
    with Session(engine) as session:
        business_id = session.get(Product, product['id']).business_id
        sale = Transaction(id='sale_refund_test', business_id=business_id, kind='sale', occurred_at=datetime.now(UTC), total=Decimal('10'), salesperson_id='cashier_a')
        sale.items.append(TransactionItem(id='line_refund_test', business_id=business_id, product_id=product['id'], position=0, quantity=Decimal('2'), unit='kg', unit_price=Decimal('5')))
        session.add(sale); session.commit()
    client.app.dependency_overrides[require_development_context] = lambda: BusinessContext('cashier_a', business_id, 'cashier')
    payload = {'sale_id': 'sale_refund_test', 'product_id': product['id'], 'quantity': '1', 'reason': 'Damaged'}
    headers = {'Idempotency-Key': 'refund-test-001'}
    first = client.post('/api/v1/refund-requests', json=payload, headers=headers)
    assert first.status_code == 201
    assert client.post('/api/v1/refund-requests', json=payload, headers=headers).json() == first.json()
    assert client.post('/api/v1/refund-requests', json={**payload, 'quantity': '2'}, headers={'Idempotency-Key': 'refund-test-002'}).status_code == 409
    client.app.dependency_overrides[require_development_context] = lambda: BusinessContext('cashier_b', business_id, 'cashier')
    assert client.get('/api/v1/refund-requests').json()['data']['items'] == []
    assert client.post('/api/v1/refund-requests', json=payload, headers={'Idempotency-Key': 'refund-test-003'}).status_code == 404
    client.app.dependency_overrides[require_development_context] = lambda: BusinessContext('owner', business_id, 'owner')
    request_id = first.json()['data']['id']
    assert client.put(f'/api/v1/refund-requests/{request_id}', json={'status': 'reviewed'}).status_code == 200
    assert client.put(f'/api/v1/refund-requests/{request_id}', json={'status': 'reviewed'}).status_code == 409


def test_concurrent_retries_apply_once(postgres_client):
    client, _ = postgres_client
    product = client.post("/api/v1/products", json={
        "name": "Wheat", "unit": "kg", "selling_price": "5.00", "reorder_level": "1.000",
    }).json()["data"]
    payload = {"product_id": product["id"], "quantity_delta": "1.000", "reason": "Stock count"}

    def submit():
        return client.post(
            "/api/v1/inventory/adjustments", json=payload,
            headers={"Idempotency-Key": "concurrent-key-001"},
        )

    with ThreadPoolExecutor(max_workers=2) as executor:
        responses = list(executor.map(lambda _: submit(), range(2)))
    assert [item.status_code for item in responses] == [201, 201]
    assert responses[0].json() == responses[1].json()
    assert client.get(f"/api/v1/products/{product['id']}").json()["data"]["current_stock"] == "1.000"

def test_low_stock_priority_before_limit_on_postgresql(postgres_client):
    client, _ = postgres_client
    for name, stock in [("Alpha", "8"), ("Beta", "5"), ("Charlie", "0")]:
        response = client.post("/api/v1/products", json={
            "name": name, "unit": "piece", "selling_price": "1", "reorder_level": "10",
        })
        assert response.status_code == 201
        if stock != "0":
            adjustment = {"product_id": response.json()["data"]["id"], "quantity_delta": stock, "reason": "Opening count"}
            assert client.post("/api/v1/inventory/adjustments", json=adjustment,
                               headers={"Idempotency-Key": f"stock-{name}-1234"}).status_code == 201
    response = client.get("/api/v1/inventory?low_stock=true&page_size=2")
    assert response.status_code == 200
    assert [item["product_name"] for item in response.json()["data"]["items"]] == ["Charlie", "Beta"]
