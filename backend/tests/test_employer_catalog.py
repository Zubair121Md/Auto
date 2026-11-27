from fastapi.testclient import TestClient

from app.main import create_app


def test_sync_employer_catalog_has_thousands_from_csv():
    client = TestClient(create_app())
    synced = client.post("/api/v1/employers/sync")
    assert synced.status_code == 200
    body = synced.json()
    assert body["total"] >= 5000
    assert body.get("greenhouse", 0) >= 5000 or body["total"] >= 5000

    stats = client.get("/api/v1/employers/stats")
    assert stats.status_code == 200
    assert stats.json()["total"] >= 5000
    assert "greenhouse" in stats.json()["by_ats"]

    listed = client.get("/api/v1/employers", params={"limit": 10, "ats_type": "greenhouse"})
    assert listed.status_code == 200
    assert len(listed.json()) == 10


def test_india_cities_meta():
    client = TestClient(create_app())
    response = client.get("/api/v1/meta/india-cities")
    assert response.status_code == 200
    body = response.json()
    keys = {c["key"] for c in body["cities"]}
    assert "hyderabad" in keys
    assert "bangalore" in keys
    assert "hyderabad" in body["defaults"]

