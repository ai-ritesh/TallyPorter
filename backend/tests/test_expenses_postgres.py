from test_inventory_postgres import postgres_client


def test_expense_creation_replay_and_business_isolation(postgres_client):
    client, _ = postgres_client
    payload = {"category": "Rent", "description": "Shop rent", "amount": "1500.00", "expense_date": "2026-01-01"}
    headers = {"Idempotency-Key": "expense-test-001"}
    first = client.post("/api/v1/expenses", json=payload, headers=headers)
    assert first.status_code == 201, first.text
    assert client.post("/api/v1/expenses", json=payload, headers=headers).json() == first.json()
    assert client.post("/api/v1/expenses", json={**payload, "amount": "2000"}, headers=headers).status_code == 409
    result = client.get("/api/v1/expenses?from=2026-01-01&to=2026-01-31")
    assert result.status_code == 200
    assert result.json()["data"]["total_amount"] == "1500.00"
    assert result.json()["meta"]["total"] == 1