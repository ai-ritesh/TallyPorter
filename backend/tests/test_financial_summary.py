from datetime import UTC, datetime
from decimal import Decimal
from app.modules.auth.models import Business
from app.modules.products.models import Product
from app.modules.transactions.models import Transaction, TransactionItem


def test_summary_uses_business_date_and_handles_unknown_tax(supplier_client):
    client, _, factory = supplier_client
    with factory() as session:
        session.add(Business(id='business_a', name='Shop', currency='INR', timezone='Asia/Kolkata'))
        session.add(Product(id='rice', business_id='business_a', name='Rice', unit='kg', selling_price=Decimal('100'), reorder_level=Decimal('0'), current_stock=Decimal('0')))
        session.flush()
        sale = Transaction(id='sale_a', business_id='business_a', kind='sale', occurred_at=datetime(2026, 1, 1, 20, 0, tzinfo=UTC), total=Decimal('105'), tax_type='intra_state')
        sale.items.append(TransactionItem(id='line_a', business_id='business_a', product_id='rice', position=0, quantity=Decimal('1'), unit='kg', unit_price=Decimal('100'), gst_rate=Decimal('5'), tax_amount=Decimal('5')))
        session.add(sale); session.commit()
    data = client.get('/api/v1/reports/financial-summary?from=2026-01-02&to=2026-01-02').json()
    assert data['meta']['timezone'] == 'Asia/Kolkata'
    assert data['data']['sales_including_tax'] == '105.00'
    assert data['data']['sales_excluding_tax'] == '100.00'
    with factory() as session:
        session.get(Transaction, 'sale_a').tax_type = None
        session.commit()
    data = client.get('/api/v1/reports/financial-summary?from=2026-01-02&to=2026-01-02').json()['data']
    assert data['sales_excluding_tax'] is None
    assert data['sales_with_unknown_tax'] == 1
