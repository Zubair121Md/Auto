from fastapi.testclient import TestClient

from app.main import create_app


def test_sync_employer_catalog_has_hundreds():
    client = TestClient(create_app())
    synced = client.post("/api/v1/employers/sync")
    assert synced.status_code == 200
    body = synced.json()
    assert body["total"] >= 500

    stats = client.get("/api/v1/employers/stats")
    assert stats.status_code == 200
    assert stats.json()["total"] >= 500
    assert "greenhouse" in stats.json()["by_ats"]

    listed = client.get("/api/v1/employers", params={"limit": 10})
    assert listed.status_code == 200
    assert len(listed.json()) == 10
