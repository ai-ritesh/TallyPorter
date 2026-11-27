from concurrent.futures import ThreadPoolExecutor

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.modules.inventory.models import StockMovement
from app.modules.products.models import Product
from app.modules.suppliers.models import Supplier
from app.modules.transactions.models import Transaction, TransactionItem
from test_inventory_postgres import postgres_client


def test_purchase_sale_atomicity_and_retry(postgres_client):
    client, engine = postgres_client
    product = client.post("/api/v1/products", json={
        "name": "Rice", "unit": "kg", "selling_price": "10.00", "reorder_level": "2.000",
    }).json()["data"]
    supplier = client.post("/api/v1/suppliers", json={"name": "Supplier"}).json()["data"]
    purchase = {
        "supplier_id": supplier["id"], "purchased_at": "2026-01-01T10:00:00Z",
        "items": [{"product_id": product["id"], "quantity": "3.500", "unit": "kg", "unit_cost": "4.50"}],
    }
    first = client.post("/api/v1/purchases", json=purchase, headers={"Idempotency-Key": "purchase-0001"})
    assert first.status_code == 201, first.text
    assert first.json()["data"]["total"] == "15.75"
    assert client.post("/api/v1/purchases", json=purchase, headers={"Idempotency-Key": "purchase-0001"}).json() == first.json()
    sale = {
        "sold_at": "2026-01-02T10:00:00Z", "payment_method": "cash", "customer_name": "Customer", "customer_phone": "1234567890", "customer_gstin": "29ABCDE1234F1Z5",
        "items": [{"product_id": product["id"], "quantity": "2.000", "unit": "kg", "unit_price": "10.00"}],
    }
    result = client.post("/api/v1/sales", json=sale, headers={"Idempotency-Key": "sale-0000001"})
    assert result.status_code == 201, result.text
    assert result.json()["data"]["total"] == "20.00"
    assert result.json()["data"]["customer_name"] == "Customer"
    assert result.json()["data"]["customer_gstin"] == "29ABCDE1234F1Z5"
    assert client.post("/api/v1/sales", json=sale, headers={"Idempotency-Key": "sale-0000001"}).json() == result.json()
    changed_customer = {**sale, "customer_name": "Someone else"}
    assert client.post("/api/v1/sales", json=changed_customer, headers={"Idempotency-Key": "sale-0000001"}).status_code == 409
    assert client.get("/api/v1/sales").json()["data"]["items"][0]["customer_phone"] == "1234567890"
    assert client.get(f"/api/v1/products/{product['id']}").json()["data"]["current_stock"] == "1.500"
    rejected = client.post("/api/v1/sales", json=sale, headers={"Idempotency-Key": "sale-0000002"})
    assert rejected.status_code == 409
    assert client.get("/api/v1/sales").json()["meta"]["total"] == 1
    assert client.get("/api/v1/purchases?from=2026-01-01&to=2026-01-01").json()["meta"]["total"] == 1


def test_upi_order_payment_status_is_shared_with_owner(postgres_client):
    from app.core.security import BusinessContext, require_development_context

    client, _ = postgres_client
    product = client.post("/api/v1/products", json={
        "name": "UPI order item", "unit": "piece", "selling_price": "25.00", "reorder_level": "0",
    }).json()["data"]
    assert client.post("/api/v1/inventory/adjustments", json={
        "product_id": product["id"], "quantity_delta": "2", "reason": "Opening stock",
    }, headers={"Idempotency-Key": "upi-order-open"}).status_code == 201

    original = client.app.dependency_overrides[require_development_context]
    client.app.dependency_overrides[require_development_context] = lambda: BusinessContext("cashier_upi", original().business_id, "cashier")
    created = client.post("/api/v1/sales", json={
        "sold_at": "2026-03-01T10:00:00Z", "payment_method": "upi",
        "items": [{"product_id": product["id"], "quantity": "1", "unit": "piece", "unit_price": "25.00"}],
    }, headers={"Idempotency-Key": "upi-order-create"})
    assert created.status_code == 201, created.text
    sale = created.json()["data"]
    assert sale["payment_status"] == "pending"

    confirmed = client.put(f"/api/v1/sales/{sale['id']}/payment-confirmation")
    assert confirmed.status_code == 200, confirmed.text
    assert confirmed.json()["data"]["payment_status"] == "paid"
    assert confirmed.json()["data"]["payment_confirmed_at"]
    assert client.get("/api/v1/sales").json()["data"]["items"][0]["payment_status"] == "paid"

    client.app.dependency_overrides[require_development_context] = lambda: BusinessContext("shop_owner", original().business_id, "owner")
    assert client.get("/api/v1/sales").json()["data"]["items"][0]["payment_status"] == "paid"
    assert client.put(f"/api/v1/sales/{sale['id']}/payment-confirmation").status_code == 403
    client.app.dependency_overrides[require_development_context] = original


def test_simultaneous_sales_do_not_oversell(postgres_client):
    client, _ = postgres_client
    product = client.post("/api/v1/products", json={
        "name": "Flour", "unit": "kg", "selling_price": "10.00", "reorder_level": "0",
    }).json()["data"]
    adjustment = {"product_id": product["id"], "quantity_delta": "1", "reason": "Opening stock"}
    assert client.post("/api/v1/inventory/adjustments", json=adjustment, headers={"Idempotency-Key": "opening-001"}).status_code == 201
    sale = {"sold_at": "2026-01-02T10:00:00Z", "items": [
        {"product_id": product["id"], "quantity": "1", "unit": "kg", "unit_price": "10"},
    ]}
    def submit(key):
        return client.post("/api/v1/sales", json=sale, headers={"Idempotency-Key": key}).status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = list(pool.map(submit, ["sale-concurrent-1", "sale-concurrent-2"]))
    assert sorted(statuses) == [201, 409]
    assert client.get(f"/api/v1/products/{product['id']}").json()["data"]["current_stock"] == "0.000"


def test_invalid_lines_roll_back_every_change(postgres_client):
    client, _ = postgres_client
    product = client.post("/api/v1/products", json={
        "name": "Oil", "unit": "litre", "selling_price": "10", "reorder_level": "0",
    }).json()["data"]
    supplier = client.post("/api/v1/suppliers", json={"name": "Supplier"}).json()["data"]
    purchase = {
        "supplier_id": supplier["id"], "purchased_at": "2026-01-01T10:00:00Z",
        "items": [
            {"product_id": product["id"], "quantity": "1", "unit": "litre", "unit_cost": "2"},
            {"product_id": product["id"], "quantity": "1", "unit": "kg", "unit_cost": "2"},
        ],
    }
    result = client.post("/api/v1/purchases", json=purchase, headers={"Idempotency-Key": "invalid-lines-1"})
    assert result.status_code == 400
    assert client.get(f"/api/v1/products/{product['id']}").json()["data"]["current_stock"] == "0.000"
    assert client.get("/api/v1/purchases").json()["meta"]["total"] == 0

    purchase["items"] = [
        {"product_id": product["id"], "quantity": "99999999999999999.999",
         "unit": "litre", "unit_cost": "999999999999999999.99"}
    ]
    result = client.post("/api/v1/purchases", json=purchase, headers={"Idempotency-Key": "overflow-value-1"})
    assert result.status_code == 400
    assert client.get(f"/api/v1/products/{product['id']}").json()["data"]["current_stock"] == "0.000"

def test_gst_rates_are_snapshotted_and_business_scoped(postgres_client):
    client, _ = postgres_client
    first = client.post("/api/v1/products", json={"name": "A", "unit": "piece", "selling_price": "100", "reorder_level": "0", "gst_rate": "3"}).json()["data"]
    second = client.post("/api/v1/products", json={"name": "B", "unit": "piece", "selling_price": "50", "reorder_level": "0", "gst_rate": "4"}).json()["data"]
    for n, product in enumerate((first, second)):
        result = client.post("/api/v1/inventory/adjustments", json={"product_id": product["id"], "quantity_delta": "5", "reason": "Opening"}, headers={"Idempotency-Key": f"opening-gst-{n}"})
        assert result.status_code == 201, result.text
    sale = {"sold_at": "2026-01-02T10:00:00Z", "tax_type": "inter_state", "items": [
        {"product_id": first["id"], "quantity": "1", "unit": "piece", "unit_price": "100"},
        {"product_id": second["id"], "quantity": "1", "unit": "piece", "unit_price": "50"}]}
    result = client.post("/api/v1/sales", json=sale, headers={"Idempotency-Key": "gst-sale-test"})
    assert result.status_code == 201, result.text
    data = result.json()["data"]
    assert (data["total"], data["tax_amount"], data["tax_type"]) == ("155.00", "5.00", "inter_state")
    assert [item["gst_rate"] for item in data["items"]] == ["3.00", "4.00"]
    changed = client.put(f"/api/v1/products/{first['id']}/gst", json={"gst_rate": "18"})
    assert changed.status_code == 200
    old = client.get("/api/v1/sales").json()["data"]["items"][0]
    assert old["items"][0]["gst_rate"] == "3.00"
    assert client.post("/api/v1/sales", json=sale, headers={"Idempotency-Key": "gst-sale-test"}).json() == result.json()
    assert client.put(f"/api/v1/products/{first['id']}/gst", json={"gst_rate": "101"}).status_code == 400
    summary = client.get("/api/v1/reports/gst-sales-summary?from=2026-01-01&to=2026-01-31")
    assert summary.status_code == 200, summary.text
    assert summary.json()["data"]["igst"] == "5.00"
    assert summary.json()["data"]["included_sales"] == 1


def test_cashier_cannot_change_product_price_in_sale(postgres_client):
    from app.core.security import BusinessContext, require_development_context
    client, _ = postgres_client
    product = client.post("/api/v1/products", json={"name": "Fixed", "unit": "piece", "selling_price": "10.00", "reorder_level": "0"}).json()["data"]
    assert client.post("/api/v1/inventory/adjustments", json={"product_id": product["id"], "quantity_delta": "2", "reason": "Opening"}, headers={"Idempotency-Key": "open-cashier-test"}).status_code == 201
    original = client.app.dependency_overrides[require_development_context]
    context = original()
    client.app.dependency_overrides[require_development_context] = lambda: BusinessContext(context.user_id, context.business_id, "cashier")
    sale = {"sold_at": "2026-01-02T10:00:00Z", "items": [{"product_id": product["id"], "quantity": "1", "unit": "piece", "unit_price": "1"}]}
    assert client.post("/api/v1/sales", json=sale, headers={"Idempotency-Key": "cashier-bad-price"}).status_code == 403
    sale["items"][0]["unit_price"] = "10"
    assert client.post("/api/v1/sales", json=sale, headers={"Idempotency-Key": "cashier-good-price"}).status_code == 201
    client.app.dependency_overrides[require_development_context] = original


def test_salesperson_history_discount_and_monthly_scope(postgres_client):
    from datetime import UTC, datetime
    from app.core.security import BusinessContext, require_development_context
    client, _ = postgres_client
    product = client.post("/api/v1/products", json={"name": "Discounted", "unit": "piece", "selling_price": "10.00", "reorder_level": "0", "discount_rate": "10", "gst_rate": "5"}).json()["data"]
    assert client.post("/api/v1/inventory/adjustments", json={"product_id": product["id"], "quantity_delta": "4", "reason": "Opening"}, headers={"Idempotency-Key": "stock-scope-test"}).status_code == 201
    original = client.app.dependency_overrides[require_development_context]
    context = original()
    payload = {"sold_at": datetime.now(UTC).isoformat(), "customer_name": "Asha Sharma", "customer_phone": "9876543210", "items": [{"product_id": product["id"], "quantity": "1", "unit": "piece", "unit_price": "9.00"}]}
    client.app.dependency_overrides[require_development_context] = lambda: BusinessContext("cashier_a", context.business_id, "cashier")
    created = client.post("/api/v1/sales", json=payload, headers={"Idempotency-Key": "scope-sale-a"})
    assert created.status_code == 201, created.text
    assert created.json()["data"]["total"] == "9.45"
    assert client.get("/api/v1/sales").json()["meta"]["total"] == 1
    assert client.get("/api/v1/sales?search=shARma").json()["meta"]["total"] == 1
    assert client.get("/api/v1/sales?search=6543").json()["meta"]["total"] == 1
    assert client.get("/api/v1/sales?search=notfound").json()["meta"]["total"] == 0
    assert client.get("/api/v1/sales?search=%25").json()["meta"]["total"] == 0
    assert client.get("/api/v1/reports/sales-overview").json()["data"]["sale_count"] == 1
    client.app.dependency_overrides[require_development_context] = lambda: BusinessContext("cashier_b", context.business_id, "cashier")
    assert client.get("/api/v1/sales").json()["meta"]["total"] == 0
    assert client.get("/api/v1/sales?search=Asha").json()["meta"]["total"] == 0
    assert client.get("/api/v1/reports/sales-overview").json()["data"]["sale_count"] == 0
    client.app.dependency_overrides[require_development_context] = original


def test_supplier_purchase_history_gst_and_payment(postgres_client):
    client, _ = postgres_client
    product = client.post("/api/v1/products", json={"name": "Tea", "unit": "pack", "selling_price": "20", "reorder_level": "0"}).json()["data"]
    supplier = client.post("/api/v1/suppliers", json={"name": "Supplier A"}).json()["data"]
    other = client.post("/api/v1/suppliers", json={"name": "Supplier B"}).json()["data"]
    purchase = {"supplier_id": supplier["id"], "purchased_at": "2026-02-01T10:00:00Z", "payment_method": "upi", "items": [{"product_id": product["id"], "quantity": "2", "unit": "pack", "unit_cost": "10", "gst_rate": "5"}]}
    result = client.post("/api/v1/purchases", json=purchase, headers={"Idempotency-Key": "gst-purchase-1"})
    assert result.status_code == 201, result.text
    assert result.json()["data"]["total"] == "21.00"
    assert result.json()["data"]["payment_method"] == "upi"
    assert result.json()["data"]["items"][0]["tax_amount"] == "1.00"
    assert client.post("/api/v1/purchases", json=purchase, headers={"Idempotency-Key": "gst-purchase-1"}).json() == result.json()
    assert client.get(f"/api/v1/purchases?supplier_id={supplier['id']}").json()["meta"]["total"] == 1
    assert client.get(f"/api/v1/purchases?supplier_id={other['id']}").json()["meta"]["total"] == 0
    assert client.get(f"/api/v1/products/{product['id']}").json()["data"]["current_stock"] == "2.000"
