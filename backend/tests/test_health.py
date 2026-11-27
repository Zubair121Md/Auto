from fastapi.testclient import TestClient

from app.main import create_app


def test_health_endpoint_returns_ok_shape():
    client = TestClient(create_app())
    response = client.get("/health")
    assert response.status_code == 200
    payload = response.json()
    assert "status" in payload
    assert "database" in payload
    assert payload["require_user_approval_before_submit"] is True


def test_health_reports_database_status():
    client = TestClient(create_app())
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["database"] in {"connected", "unavailable"}
