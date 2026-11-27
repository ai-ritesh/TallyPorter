from datetime import UTC, datetime
from decimal import Decimal

from app.modules.auth.models import Business
from app.modules.transactions.models import Transaction, TransactionItem


def test_dashboard_and_inventory_are_scoped_and_use_real_values(supplier_client):
    client, current, factory = supplier_client
    with factory() as session:
        session.add_all([
            Business(id="business_a", name="First", currency="INR", timezone="Asia/Kolkata"),
            Business(id="business_b", name="Second", currency="INR", timezone="UTC"),
            Transaction(id="sale_one", business_id="business_a", kind="sale", total=Decimal("15.50"),
                        occurred_at=datetime(2026, 1, 1, 19, 0, tzinfo=UTC)),
            Transaction(id="sale_two", business_id="business_b", kind="sale", total=Decimal("999"),
                        occurred_at=datetime(2026, 1, 1, 20, 0, tzinfo=UTC)),
        ])
        session.commit()

    created = client.post("/api/v1/products", json={
        "name": "Rice", "sku": "RICE", "unit": "kg",
        "selling_price": "10.00", "reorder_level": "1.000",
    })
    assert created.status_code == 201
    inventory = client.get("/api/v1/inventory?search=RICE&low_stock=true").json()
    assert inventory["meta"]["total"] == 1
    assert inventory["data"]["items"][0]["stock_status"] == "out_of_stock"
    assert inventory["data"]["items"][0]["inventory_value"] is None

    dashboard = client.get("/api/v1/dashboard/summary?from=2026-01-02&to=2026-01-02").json()
    assert dashboard["data"]["month_sales"] == "15.50"
    assert dashboard["data"]["low_stock_count"] == 1
    assert dashboard["data"]["inventory_value"] is None
    assert dashboard["data"]["gross_profit_estimate"] is None
    current["business_id"] = "business_b"
    assert client.get("/api/v1/inventory").json()["data"]["items"] == []
    assert client.get("/api/v1/dashboard/summary?from=2026-01-02&to=2026-01-02").json()["data"]["month_sales"] == "0.00"


def test_dashboard_and_inventory_require_authentication(settings):
    from fastapi.testclient import TestClient
    from app.main import create_app
    with TestClient(create_app(settings)) as client:
        assert client.get("/api/v1/inventory").status_code == 401
        assert client.get("/api/v1/dashboard/summary").status_code == 401

def test_top_selling_product_uses_all_today_sales_and_business_scope(supplier_client):
    client, current, factory = supplier_client
    with factory() as session:
        session.add_all([
            Business(id="business_a", name="First", currency="INR", timezone="Asia/Kolkata"),
            Business(id="business_b", name="Second", currency="INR", timezone="UTC"),
        ])
        session.commit()
    first = client.post("/api/v1/products", json={
        "name": "Rice", "unit": "kg", "selling_price": "5", "reorder_level": "1",
    }).json()["data"]
    second = client.post("/api/v1/products", json={
        "name": "Tea", "unit": "pack", "selling_price": "5", "reorder_level": "1",
    }).json()["data"]
    with factory() as session:
        first_sale = Transaction(id="today_one", business_id="business_a", kind="sale",
                                 total=Decimal("15"), occurred_at=datetime.now(UTC))
        first_sale.items = [
            TransactionItem(id="line_a", business_id="business_a", product_id=first["id"],
                            position=0, quantity=Decimal("2.000"), unit="kg", unit_price=Decimal("5")),
            TransactionItem(id="line_b", business_id="business_a", product_id=second["id"],
                            position=1, quantity=Decimal("1.000"), unit="pack", unit_price=Decimal("5")),
        ]
        second_sale = Transaction(id="today_two", business_id="business_a", kind="sale",
                                  total=Decimal("10"), occurred_at=datetime.now(UTC))
        second_sale.items = [
            TransactionItem(id="line_c", business_id="business_a", product_id=second["id"],
                            position=0, quantity=Decimal("2.000"), unit="pack", unit_price=Decimal("5")),
        ]
        session.add_all([first_sale, second_sale])
        session.commit()
    summary = client.get("/api/v1/dashboard/summary").json()["data"]
    assert summary["top_selling_product"] == {
        "id": second["id"], "name": "Tea", "quantity": "3.000", "unit": "pack",
    }
    current["business_id"] = "business_b"
    assert client.get("/api/v1/dashboard/summary").json()["data"]["top_selling_product"] is None


def test_low_stock_is_prioritized_before_pagination(supplier_client):
    client, _, factory = supplier_client
    for name in ["A", "B", "C"]:
        assert client.post("/api/v1/products", json={
            "name": name, "unit": "piece", "selling_price": "1", "reorder_level": "10",
        }).status_code == 201
    from sqlalchemy import select
    from app.modules.products.models import Product
    with factory() as session:
        for product in session.scalars(select(Product)):
            product.current_stock = {"A": Decimal("8"), "B": Decimal("5"), "C": Decimal("0")}[product.name]
        session.commit()
    items = client.get("/api/v1/inventory?low_stock=true&page_size=2").json()["data"]["items"]
    assert [item["product_name"] for item in items] == ["C", "B"]