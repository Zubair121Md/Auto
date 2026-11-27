from fastapi.testclient import TestClient

from app.main import create_app


def test_save_and_suggest_answer_memory():
    client = TestClient(create_app())
    saved = client.post(
        "/api/v1/agent/answers",
        json={
            "question": "What is your notice period?",
            "answer": "Available to join in 30 days",
            "source": "manual",
        },
    )
    assert saved.status_code == 200
    assert saved.json()["answer"] == "Available to join in 30 days"

    suggested = client.post(
        "/api/v1/agent/answers/suggest",
        json={"question": "Please describe your notice period"},
    )
    assert suggested.status_code == 200
    body = suggested.json()
    assert "30 days" in body["answer"]
    assert body["confidence"] >= 0.5

    listed = client.get("/api/v1/agent/answers")
    assert listed.status_code == 200
    assert any("notice" in a["question_raw"].lower() for a in listed.json())


def test_assist_task_requires_real_url():
    client = TestClient(create_app())
    # import a real-looking job
    job = client.post(
        "/api/v1/jobs/import",
        json={
            "url": "https://boards.greenhouse.io/demo/jobs/123",
            "job_title": "Analyst",
            "company_name": "Demo Co",
            "location": "Hyderabad, India",
            "description_text": "SQL Excel analyst role 8-12 LPA",
        },
    )
    assert job.status_code == 200
    prepared = client.post(
        "/api/v1/applications/prepare",
        json={"job_id": job.json()["id"]},
    )
    assert prepared.status_code == 200
    task = client.post(
        "/api/v1/agent/tasks",
        json={"application_id": prepared.json()["id"]},
    )
    assert task.status_code == 200
    assert task.json()["status"] == "queued"
    assert task.json()["payload_json"]["candidate"]["email"] is not None
