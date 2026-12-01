from collections.abc import Iterator

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.dependencies import get_db_session
from app.database.base import Base
from app.main import create_app
from app.modules.auth.models import Business, LoginSession, Membership, User
from app.modules.auth.passwords import hash_password


def test_register_login_logout_and_business_isolation(settings):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    factory = sessionmaker(engine, expire_on_commit=False)
    app = create_app(settings)

    def database() -> Iterator[Session]:
        with factory() as session:
            yield session

    app.dependency_overrides[get_db_session] = database
    payload = {
        "name": "Owner", "email": "owner@example.com", "password": "correct horse battery",
        "business_name": "My Shop",
    }
    with factory() as session:
        session.add_all([User(id="owner", name="Owner", email=payload["email"], password_hash=hash_password(payload["password"]), is_active=True), Business(id="shop", name="My Shop", currency="INR", timezone="Asia/Kolkata")])
        session.flush()
        session.add(Membership(user_id="owner", business_id="shop", role="owner"))
        session.commit()
    with TestClient(app) as client:
        app.state.session_factory = factory
        assert client.post("/api/v1/auth/register", json=payload).status_code == 409
        new_owner = {**payload, "email": "new-owner@example.com", "business_name": "New Shop"}
        assert client.post("/api/v1/auth/register", json=new_owner).status_code == 201
        owner_login = client.post("/api/v1/auth/login", json={"email": new_owner["email"], "password": new_owner["password"], "role": "admin"})
        assert owner_login.status_code == 200
        new_owner_context = client.get("/api/v1/auth/me", headers={"Authorization": "Bearer " + owner_login.json()["data"]["access_token"]})
        assert new_owner_context.json()["data"]["business"]["name"] == "New Shop"
        response = client.post("/api/v1/auth/login", json={"email": payload["email"], "password": payload["password"], "role": "admin"})
        assert response.status_code == 200, response.text
        assert response.headers["cache-control"] == "no-store"
        token = response.json()["data"]["access_token"]
        headers = {"Authorization": f"Bearer {token}"}
        me = client.get("/api/v1/auth/me", headers=headers)
        assert me.status_code == 200
        assert me.headers["cache-control"] == "no-store"
        assert me.json()["data"]["business"]["name"] == "My Shop"
        assert client.put('/api/v1/auth/business/upi', headers=headers, json={'upi_id': 'ritesh7503@ybl'}).status_code == 200
        assert client.get('/api/v1/auth/me', headers=headers).json()['data']['business']['upi_id'] == 'ritesh7503@ybl'
        assert client.put('/api/v1/auth/business/upi', headers=headers, json={'upi_id': 'invalid'}).status_code == 422
        profile = {"name": "Updated Shop", "currency": "INR", "timezone": "Asia/Kolkata"}
        assert client.put('/api/v1/auth/business/profile', headers=headers, json=profile).status_code == 200
        assert client.get('/api/v1/auth/me', headers=headers).json()['data']['business']['name'] == 'Updated Shop'
        assert client.put('/api/v1/auth/business/profile', headers=headers, json={**profile, 'timezone': 'Invalid/Zone'}).status_code == 400
        assert client.post('/api/v1/products', headers=headers, json={'name': 'Rice', 'unit': 'kg', 'selling_price': '10', 'reorder_level': '0'}).status_code == 201
        assert client.put('/api/v1/auth/business/profile', headers=headers, json={**profile, 'currency': 'USD'}).status_code == 409
        gst = client.put("/api/v1/auth/business/gstin", headers=headers, json={"gstin": "29ABCDE1234F1Z5"})
        assert gst.status_code == 200, gst.text
        assert client.get("/api/v1/auth/me", headers=headers).json()["data"]["business"]["gstin"] == "29ABCDE1234F1Z5"
        assert client.put("/api/v1/auth/business/gstin", headers=headers, json={"gstin": "bad"}).status_code == 422
        assert client.put("/api/v1/auth/business/gstin", headers=headers, json={"gstin": None}).status_code == 200
        with factory() as session:
            user = session.scalar(select(User))
            assert payload["password"] not in user.password_hash
            assert session.get(LoginSession, token) is None
        signup = {"name": "Cashier", "email": "cashier@example.com", "password": "strong staff password", "business_code": "shop"}
        assert client.post("/api/v1/auth/sales-register", json={**signup, "business_code": "wrong"}).status_code == 400
        staff = client.post("/api/v1/auth/sales-register", json=signup)
        assert staff.status_code == 201, staff.text
        assert client.post("/api/v1/auth/sales-register", json=signup).status_code == 409
        login_payload = {"email": signup["email"], "password": signup["password"], "role": "sales"}
        assert client.post("/api/v1/auth/login", json=login_payload).status_code == 403
        people = client.get("/api/v1/auth/sales-staff", headers=headers).json()["data"]["items"]
        assert len(people) == 1 and not people[0]["is_active"]
        assert client.put(f"/api/v1/auth/sales-staff/{people[0]['id']}/approval", headers=headers).status_code == 200
        assert client.post("/api/v1/auth/login", json={**login_payload, "role": "admin"}).status_code == 403
        staff_login = client.post("/api/v1/auth/login", json=login_payload)
        assert staff_login.status_code == 200
        staff_headers = {"Authorization": "Bearer " + staff_login.json()["data"]["access_token"]}
        assert client.put('/api/v1/auth/business/upi', headers=staff_headers, json={'upi_id': 'other@upi'}).status_code == 403
        assert client.put('/api/v1/auth/business/profile', headers=staff_headers, json=profile).status_code == 403
        assert client.get("/api/v1/auth/me", headers=staff_headers).json()["data"]["user"]["role"] == "cashier"
        assert client.get("/api/v1/products", headers=staff_headers).status_code == 200
        assert client.get("/api/v1/sales", headers=staff_headers).status_code == 200
        assert client.get("/api/v1/sales", headers=headers).status_code == 200
        assert client.post("/api/v1/sales", headers={**headers, "Idempotency-Key": "admin-sale-test"}, json={"sold_at": "2026-01-01T12:00:00Z", "items": [{"product_id": "p", "unit": "piece", "quantity": "1", "unit_price": "10"}]}).status_code == 403
        assert client.get("/api/v1/reports/financial-summary", headers=staff_headers).status_code == 403
        assert client.post("/api/v1/products", headers=staff_headers, json={"name": "Test", "unit": "piece", "selling_price": "1", "reorder_level": "0"}).status_code == 403
        assert client.put(f"/api/v1/auth/sales-staff/{people[0]['id']}/approval", headers=staff_headers).status_code == 403
        edit_url = f"/api/v1/auth/sales-staff/{people[0]['id']}"
        assert client.put(edit_url, headers=staff_headers, json={"name": "X", "email": "x@example.com", "is_active": True}).status_code == 403
        edit = client.put(edit_url, headers=headers, json={"name": "Updated Cashier", "email": "updated@example.com", "is_active": False})
        assert edit.status_code == 200, edit.text
        assert client.get("/api/v1/auth/me", headers=staff_headers).status_code == 401
        assert client.post("/api/v1/auth/login", json={**login_payload, "email": "updated@example.com"}).status_code == 403
        assert client.put(edit_url, headers=headers, json={"name": "Updated Cashier", "email": "updated@example.com", "is_active": True}).status_code == 200
        assert client.post("/api/v1/auth/login", json={**login_payload, "email": "updated@example.com"}).status_code == 200
        assert client.post("/api/v1/auth/login", json={
            "email": payload["email"], "password": "wrong password",
        }).status_code == 401
        login = client.post("/api/v1/auth/login", json={
            "email": payload["email"].upper(), "password": payload["password"],
        })
        assert login.status_code == 200
        assert client.post("/api/v1/auth/logout", headers=headers).status_code == 200
        assert client.get("/api/v1/auth/me", headers=headers).status_code == 401
    engine.dispose()
