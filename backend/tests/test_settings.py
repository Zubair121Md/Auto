from fastapi.testclient import TestClient

from app.main import create_app


def test_settings_exposes_pacing_and_policy():
    client = TestClient(create_app())
    response = client.get("/api/v1/settings")
    assert response.status_code == 200
    body = response.json()
    assert body["policy"]["no_bot_evasion"] is True
    assert body["policy"]["human_approval_required"] is True
    assert "scheduler" in body
    assert body["source_request_gap_seconds"] >= 0
