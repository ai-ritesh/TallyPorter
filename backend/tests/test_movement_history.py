from datetime import UTC, datetime
from decimal import Decimal

from app.modules.inventory.models import StockMovement
from app.modules.products.models import Product


def test_movement_history_scopes_and_paginates(supplier_client):
    client, current, factory = supplier_client
    with factory() as session:
        for business in ("business_a", "business_b"):
            product = Product(id=f"product_{business}", business_id=business, name="Rice", unit="kg",
                              selling_price=Decimal("10"), reorder_level=Decimal("1"), current_stock=Decimal("2"))
            session.add(product)
            session.flush()
            for index in range(2):
                session.add(StockMovement(id=f"movement_{business}_{index}", business_id=business,
                    product_id=product.id, quantity_delta=Decimal("1"), reason="purchase", created_at=datetime.now(UTC)))
        session.commit()
    response = client.get('/api/v1/inventory/movements?page=1&page_size=1')
    assert response.status_code == 200
    assert response.json()['meta']['total'] == 2
    assert len(response.json()['data']['items']) == 1
    assert response.json()['data']['items'][0]['product_id'] == 'product_business_a'
    assert client.get('/api/v1/inventory/movements?product_id=product_business_b').json()['data']['items'] == []
    current['business_id'] = 'business_b'
    assert client.get('/api/v1/inventory/movements').json()['data']['items'][0]['product_id'] == 'product_business_b'
