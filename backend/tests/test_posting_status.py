from app.services.posting_status import interpret_playwright_result


def test_interpret_playwright_active():
    out = interpret_playwright_result(
        {
            "active": True,
            "reason": "ok",
            "status_code": 200,
            "title": "Software Engineer",
            "final_url": "https://boards.greenhouse.io/acme/jobs/1",
        }
    )
    assert out["active"] is True
    assert out["method"] == "playwright"
    assert out["status_code"] == 200


def test_interpret_playwright_inactive():
    out = interpret_playwright_result({"active": False, "reason": "closed_phrase:expired"})
    assert out["active"] is False
    assert "closed" in out["reason"]
