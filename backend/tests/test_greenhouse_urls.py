from app.utils.greenhouse_urls import prefer_greenhouse_job_url, extract_greenhouse_ids


def test_rewrites_syndigo_marketing_url():
    out = prefer_greenhouse_job_url(
        absolute_url="https://syndigo.com/open-positions?gh_jid=6206319004",
        board="syndigo",
        job_id="6206319004",
    )
    assert out == "https://job-boards.greenhouse.io/embed/job_app?for=syndigo&token=6206319004"


def test_keeps_boards_url():
    out = prefer_greenhouse_job_url(
        absolute_url="https://boards.greenhouse.io/stripe/jobs/123",
        board="stripe",
        job_id=123,
    )
    assert out == "https://job-boards.greenhouse.io/embed/job_app?for=stripe&token=123"


def test_extract_ids():
    b, j = extract_greenhouse_ids("https://boards.greenhouse.io/syndigo/jobs/6206319004")
    assert b == "syndigo" and j == "6206319004"
    b2, j2 = extract_greenhouse_ids("https://syndigo.com/open-positions?gh_jid=6256294004")
    assert j2 == "6256294004"
