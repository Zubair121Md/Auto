from app.utils.normalize import canonicalize_url, content_hash, normalize_job


def test_canonicalize_strips_utm():
    url = "https://Example.com/jobs/123/?utm_source=x&ref=y"
    assert canonicalize_url(url) == "https://example.com/jobs/123"


def test_duplicate_hash_stable():
    a = content_hash("BA", "Acme", "India", "SQL Excel reporting")
    b = content_hash("BA", "Acme", "India", "SQL Excel reporting")
    assert a == b


def test_normalize_extracts_lpa():
    job = normalize_job(
        {
            "source_name": "manual_import",
            "job_title": "Business Analyst",
            "company_name": "Acme",
            "location": "Bengaluru, India",
            "description_text": "Compensation 8-10 LPA. Hybrid.",
            "canonical_url": "https://example.com/jobs/1",
        }
    )
    assert job["lpa_min"] == 8.0
    assert job["lpa_max"] == 10.0
    assert job["work_mode"] == "hybrid"
