from fastapi.testclient import TestClient

from app.main import create_app


def test_profile_seeds_role_tracks_with_lpa():
    client = TestClient(create_app())
    response = client.get("/api/v1/profile")
    assert response.status_code == 200
    payload = response.json()
    assert len(payload["role_profiles"]) >= 6
    names = {role["name"] for role in payload["role_profiles"]}
    assert "Business Analyst" in names
    assert "Python Developer" in names
    assert "Software Developer" in names
    ba = next(r for r in payload["role_profiles"] if r["slug"] == "business-analyst")
    assert ba["target_lpa_min"] is not None
    assert ba["required_skills_json"]


def test_lpa_check_endpoint():
    client = TestClient(create_app())
    profile = client.get("/api/v1/profile").json()
    role_id = profile["role_profiles"][0]["id"]
    response = client.post(
        "/api/v1/profile/lpa-check",
        json={
            "role_profile_id": role_id,
            "job_description": "Business Analyst role. Compensation: 9-12 LPA.",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["jd_lpa_min"] == 9.0
    assert body["jd_lpa_max"] == 12.0
    assert "resume" in body["explanation"].lower() or body["status"] in {
        "match",
        "below_target",
        "above_target",
        "missing_jd",
        "unknown",
    }
