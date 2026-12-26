import uuid
import pytest
from fastapi.testclient import TestClient

from app.main import app  # noqa: E402
from app.database import init_db  # noqa: E402

init_db()
client = TestClient(app, raise_server_exceptions=False)

def _fresh_user():
    email = f"user-{uuid.uuid4().hex[:10]}@example.com"
    r = client.post("/api/v1/auth/register", json={
        "email": email, "password": "Str0ngPassw0rd!", "full_name": "Test Trader"})
    assert r.status_code == 201, r.text
    tok = client.post("/api/v1/auth/login", json={
        "email": email, "password": "Str0ngPassw0rd!"}).json()["access_token"]
    return email, {"Authorization": f"Bearer {tok}"}

def test_health():
    assert client.get("/health").json()["status"] == "ok"

def test_register_login_me_and_unauthorized_blocked():
    email, h = _fresh_user()
    me = client.get("/api/v1/auth/me", headers=h)
    assert me.status_code == 200 and me.json()["email"] == email
    assert client.get("/api/v1/accounts").status_code == 401

def test_account_create_and_disconnected_order_blocked():
    _, h = _fresh_user()
    r = client.post("/api/v1/accounts", headers=h, json={
        "alias": "Demo MT5", "broker_name": "Headway", "gateway_url": "http://127.0.0.1:9",
        "gateway_token": "secret-token", "account_type": "DEMO", "margin_mode": "HEDGING"})
    assert r.status_code == 201, r.text
    acct = r.json()["id"]
    assert "secret-token" not in r.text  # secret never returned
    key = f"idem-{uuid.uuid4().hex[:16]}"
    o = client.post("/api/v1/trading/orders", headers=h, json={
        "account_id": acct, "symbol": "EURUSD", "side": "BUY", "order_type": "MARKET",
        "volume": 0.01, "sl": 1.09, "tp": 1.12, "idempotency_key": key})
    assert o.status_code == 201, o.text
    assert o.json()["status"] == "REJECTED"  # fail-closed: no fake confirmation
    o2 = client.post("/api/v1/trading/orders", headers=h, json={
        "account_id": acct, "symbol": "EURUSD", "side": "BUY", "order_type": "MARKET",
        "volume": 0.01, "sl": 1.09, "tp": 1.12, "idempotency_key": key})
    assert o2.json()["id"] == o.json()["id"]  # idempotent replay, no resubmit

def test_risk_settings_roundtrip():
    _, h = _fresh_user()
    acct = client.post("/api/v1/accounts", headers=h, json={
        "alias": "RiskTest", "gateway_url": "http://127.0.0.1:9"}).json()["id"]
    r = client.put(f"/api/v1/risk/settings?account_id={acct}", headers=h,
                   json={"risk_per_trade_pct": 0.5, "max_daily_loss_pct": 2.0})
    assert r.status_code == 200 and r.json()["risk_per_trade_pct"] == 0.5
