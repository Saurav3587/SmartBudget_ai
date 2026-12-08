"""Backend API integration tests for Kuberix auth, CORS, health, and ledger isolation."""

from datetime import datetime, timezone
from jose import jwt

from app.security import ALGORITHM, SECRET_KEY


def _register_user(client, name="Saurav Test", email="saurav@example.com", phone="+919876543210", password="Test@1234"):
    return client.post(
        "/api/auth/register",
        json={
            "name": name,
            "email": email,
            "phone": phone,
            "password": password,
        },
    )


def test_health_get_and_head(client):
    get_res = client.get("/api/health")
    assert get_res.status_code == 200
    assert get_res.json()["status"] == "healthy"

    head_res = client.head("/api/health")
    assert head_res.status_code == 200


def test_capacitor_cors_preflight(client):
    res = client.options(
        "/api/auth/login",
        headers={
            "Origin": "https://localhost",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert res.status_code == 200
    assert res.headers.get("access-control-allow-origin") == "https://localhost"


def test_register_and_login_remember_me(client):
    reg_res = _register_user(client)
    assert reg_res.status_code == 201
    reg_data = reg_res.json()
    assert reg_data["user"]["user_id"].startswith("SB")

    short_login = client.post(
        "/api/auth/login",
        json={"identifier": "saurav@example.com", "password": "Test@1234"},
    )
    assert short_login.status_code == 200
    short_payload = jwt.decode(short_login.json()["access_token"], SECRET_KEY, algorithms=[ALGORITHM])

    long_login = client.post(
        "/api/auth/login",
        json={"identifier": "+919876543210", "password": "Test@1234", "remember_me": True},
    )
    assert long_login.status_code == 200
    long_payload = jwt.decode(long_login.json()["access_token"], SECRET_KEY, algorithms=[ALGORITHM])

    now_ts = datetime.now(timezone.utc).timestamp()
    assert short_payload["exp"] - now_ts < 60 * 60 + 60
    assert long_payload["exp"] - now_ts > 60 * 60 * 24 * 20


def test_duplicate_email_rejected(client):
    assert _register_user(client).status_code == 201
    dup = _register_user(client, phone="+919999999999")
    assert dup.status_code == 400


def test_user_expense_isolation(client):
    u1_token = _register_user(client, email="u1@example.com", phone="+919800000001").json()["access_token"]
    u2_token = _register_user(client, email="u2@example.com", phone="+919800000002").json()["access_token"]

    created = client.post(
        "/api/expenses/",
        headers={"Authorization": f"Bearer {u1_token}"},
        json={"category": "food", "amount": 250.0, "description": "Coffee"},
    )
    assert created.status_code == 200
    exp_id = created.json()["id"]

    u2_list = client.get("/api/expenses/", headers={"Authorization": f"Bearer {u2_token}"})
    assert u2_list.status_code == 200
    assert u2_list.json() == []

    u2_del = client.delete(f"/api/expenses/{exp_id}", headers={"Authorization": f"Bearer {u2_token}"})
    assert u2_del.status_code == 404
