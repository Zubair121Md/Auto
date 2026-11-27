import uuid

from fastapi.testclient import TestClient

from app.main import create_app


def test_prepare_approve_and_learn_edits():
    client = TestClient(create_app())
    token = uuid.uuid4().hex[:8]
    imported = client.post(
        "/api/v1/jobs/import",
        json={
            "url": f"https://example.com/jobs/app-flow-{token}",
            "job_title": "Data Analyst",
            "company_name": "Insight Co",
            "location": "Pune, India",
            "description_text": "Analyst role with SQL. 9-12 LPA.",
        },
    )
    assert imported.status_code == 200
    job_id = imported.json()["id"]

    prepared = client.post(
        "/api/v1/applications/prepare",
        json={"job_id": job_id, "notes": "prefer morning interviews"},
    )
    assert prepared.status_code == 200
    app = prepared.json()
    assert app["status"] == "USER_REVIEW"
    assert app["events"]

    approved = client.post(f"/api/v1/applications/{app['id']}/approve")
    assert approved.status_code == 200
    assert approved.json()["status"] == "READY_TO_APPLY"

    edited = client.patch(
        f"/api/v1/applications/{app['id']}",
        json={"notes": "use BA resume", "user_edits": {"resume_pref": "ba"}},
    )
    assert edited.status_code == 200
    assert edited.json()["notes"] == "use BA resume"

    submitted = client.post(f"/api/v1/applications/{app['id']}/mark-submitted")
    assert submitted.status_code == 200
    assert submitted.json()["status"] == "SUBMITTED_BY_USER"

    listed = client.get("/api/v1/applications")
    assert listed.status_code == 200
    assert any(item["id"] == app["id"] for item in listed.json())
