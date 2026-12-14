from fastapi.testclient import TestClient

from app.main import create_app


def test_integrations_lists_portals():
    client = TestClient(create_app())
    response = client.get("/api/v1/integrations")
    assert response.status_code == 200
    names = {item["source_name"] for item in response.json()}
    assert "manual_import" in names
    assert "remotive" in names
    assert "naukri" in names
    assert "linkedin" in names


def test_manual_import_matches_role_and_lpa():
    client = TestClient(create_app())
    response = client.post(
        "/api/v1/jobs/import",
        json={
            "url": "https://jobs.example-corp.test/jobs/ba-1",
            "job_title": "Business Analyst",
            "company_name": "Acme Analytics",
            "location": "Bengaluru, India",
            "description_text": (
                "Looking for a business analyst with SQL, Excel, stakeholder management. "
                "Hybrid role. Compensation: 8-11 LPA."
            ),
        },
    )
    assert response.status_code == 200
    job = response.json()
    assert job["matched_role_slug"] in {"business-analyst", "data-analyst"}
    assert job["lpa_min"] == 8.0
    assert job["lpa_max"] == 11.0
    assert job["lpa_fit_status"] in {"match", "below_target", "above_target", "missing_jd"}
    assert job["work_mode"] == "hybrid"

    listed = client.get(
        "/api/v1/jobs",
        params={
            "role_slug": job["matched_role_slug"],
            "verified_only": "false",
            "cities": "hyderabad,bangalore",
        },
    )
    assert listed.status_code == 200
    assert any(item["id"] == job["id"] for item in listed.json())


def test_duplicate_import_updates_not_duplicates():
    client = TestClient(create_app())
    payload = {
        "url": "https://jobs.example-corp.test/jobs/dup-1",
        "job_title": "Python Developer",
        "company_name": "DevCo",
        "location": "Bengaluru",
        "description_text": "Python FastAPI SQL Git. 10-14 LPA.",
    }
    first = client.post("/api/v1/jobs/import", json=payload)
    second = client.post("/api/v1/jobs/import", json=payload)
    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json()["id"] == second.json()["id"]
