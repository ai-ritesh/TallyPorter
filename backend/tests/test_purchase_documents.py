import base64
from datetime import UTC, datetime
from decimal import Decimal
from app.modules.transactions.models import Transaction


def test_purchase_documents_are_business_scoped(supplier_client):
    client, current, factory = supplier_client
    with factory() as session:
        session.add(Transaction(id='purchase_a', business_id='business_a', kind='purchase', occurred_at=datetime.now(UTC), total=Decimal('10')))
        session.commit()
    url = '/api/v1/purchases/purchase_a/documents'
    payload = {'filename': 'invoice.pdf', 'content_type': 'application/pdf', 'content_base64': base64.b64encode(b'%PDF-1.4 example').decode()}
    assert client.post(url, json={**payload, 'content_type': 'image/png'}).status_code == 400
    created = client.post(url, json=payload)
    assert created.status_code == 201
    doc_id = created.json()['data']['id']
    assert client.get(url).json()['data']['items'][0]['id'] == doc_id
    assert client.get(url + '/' + doc_id).json()['data']['content_base64'] == payload['content_base64']
    current['business_id'] = 'business_b'
    assert client.get(url).status_code == 404
    assert client.get(url + '/' + doc_id).status_code == 404
    assert client.post(url, json=payload).status_code == 404
