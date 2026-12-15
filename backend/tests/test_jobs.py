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
            "url": "https://boards.greenhouse.io/acmetestba/jobs/880011",
            "job_title": "Business Analyst Role Unique BA9",
            "company_name": "Acme Analytics Unique BA9",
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
            "q": "Unique BA9",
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


def test_applied_job_not_reopened_by_rescrape():
    client = TestClient(create_app())
    payload = {
        "url": "https://boards.greenhouse.io/acme/jobs/999001",
        "job_title": "Junior Analyst Unique AP1",
        "company_name": "Acme Unique Applied Co",
        "location": "Bengaluru, India",
        "description_text": "SQL Excel 0-2 years. 8-10 LPA.",
    }
    created = client.post("/api/v1/jobs/import", json=payload)
    assert created.status_code == 200
    job_id = created.json()["id"]
    applied = client.post(f"/api/v1/jobs/{job_id}/applied")
    assert applied.status_code == 200
    assert applied.json()["user_state"] == "applied"

    # Re-scrape with different JD text (new content hash) + trailing slash URL
    again = client.post(
        "/api/v1/jobs/import",
        json={
            **payload,
            "url": payload["url"] + "/",
            "description_text": payload["description_text"] + " Hybrid onsite.",
        },
    )
    assert again.status_code == 200
    assert again.json()["id"] == job_id
    assert again.json()["user_state"] == "applied"

    open_feed = client.get(
        "/api/v1/jobs",
        params={
            "verified_only": "false",
            "cities": "hyderabad,bangalore",
            "unapplied_only": "true",
            "q": "Junior Analyst Unique AP1",
        },
    )
    assert open_feed.status_code == 200
    assert all(item["id"] != job_id for item in open_feed.json())


def test_dismissed_job_not_reopened_by_title_company():
    client = TestClient(create_app())
    payload = {
        "url": "https://boards.greenhouse.io/acme/jobs/999002",
        "job_title": "Skip Me Analyst Unique SK1",
        "company_name": "Skip Unique Co",
        "location": "Hyderabad, India",
        "description_text": "Fresher analyst role 0-1 years.",
    }
    created = client.post("/api/v1/jobs/import", json=payload)
    job_id = created.json()["id"]
    assert client.post(f"/api/v1/jobs/{job_id}/dismiss").status_code == 200

    # Different URL, same title+company — must attach to dismissed row
    again = client.post(
        "/api/v1/jobs/import",
        json={
            **payload,
            "url": "https://jobs.lever.co/skipunique/abc-def",
            "description_text": "Fresher analyst role 0-1 years. Updated copy.",
        },
    )
    assert again.status_code == 200
    assert again.json()["id"] == job_id
    assert again.json()["user_state"] == "dismissed"
