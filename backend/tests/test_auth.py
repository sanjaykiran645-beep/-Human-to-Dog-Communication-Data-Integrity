import uuid

from tests.conftest import auth_header


def test_legacy_email_auth_routes_removed(client):
    assert client.post("/api/auth/register", json={"email": "a@example.com", "password": "longenough", "name": "A"}).status_code in {404, 405}
    assert client.post("/api/auth/login", json={"email": "a@example.com", "password": "longenough"}).status_code in {404, 405}
    assert client.get("/api/auth/me").status_code == 404


def test_missing_or_invalid_workspace_key_rejected(client):
    assert client.get("/api/dogs").status_code == 401
    assert client.get("/api/dogs", headers={"X-Workspace-Key": "short"}).status_code == 401
    assert client.get("/api/dogs", headers={"X-Workspace-Key": "invalid key with spaces!"}).status_code == 401


def test_valid_workspace_key_auto_provisions_isolated_workspace(client):
    key = str(uuid.uuid4())
    r = client.get("/api/dogs", headers=auth_header(key))
    assert r.status_code == 200
    assert r.json() == []
    assert r.headers.get("X-Content-Type-Options") == "nosniff"
    assert r.headers.get("X-Frame-Options") == "DENY"
    assert r.headers.get("Referrer-Policy") == "no-referrer"
