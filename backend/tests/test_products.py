from jsonschema import Draft202012Validator


def test_product_create_search_and_isolation(supplier_client, contract):
    client, current, _ = supplier_client
    response = client.post("/api/v1/products", json={
        "name": "Rice", "sku": "R-1", "unit": "kg",
        "selling_price": "60.00", "reorder_level": "10.000", "expiry_date": "2027-02-01",
    })
    assert response.status_code == 201
    Draft202012Validator({
        "$ref": "#/components/schemas/ProductResponse",
        "components": contract["components"],
    }).validate(response.json())
    product = response.json()["data"]
    assert product["current_stock"] == "0.000"
    assert product["expiry_date"] == "2027-02-01"
    assert client.get("/api/v1/products?search=R-1&low_stock=true").json()["meta"]["total"] == 1
    assert client.get("/api/v1/products?low_stock=false").json()["meta"]["total"] == 0
    assert client.get(f"/api/v1/products/{product['id']}").status_code == 200
    assert client.put(f"/api/v1/products/{product['id']}/gst", json={"gst_rate": "4"}).json()["data"]["gst_rate"] == "4.00"
    edited = client.put(f"/api/v1/products/{product['id']}", json={"name": "Rice new", "unit": "kg", "selling_price": "70", "reorder_level": "5", "gst_rate": "5", "discount_rate": "10"})
    assert edited.status_code == 200 and edited.json()["data"]["discount_rate"] == "10.00"
    current["business_id"] = "business_b"
    assert client.put(f"/api/v1/products/{product['id']}/gst", json={"gst_rate": "5"}).status_code == 404
    assert client.get(f"/api/v1/products/{product['id']}").status_code == 404
    assert client.get("/api/v1/products").json()["data"]["items"] == []


def test_product_requires_decimal_strings(supplier_client):
    client, _, _ = supplier_client
    response = client.post("/api/v1/products", json={
        "name": "Rice", "unit": "kg",
        "selling_price": 60.0, "reorder_level": "1.000",
    })
    assert response.status_code == 422