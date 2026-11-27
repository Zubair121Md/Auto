from app.services.extraction import extract_job_fields
from app.services.quality_control import validate_job_record
from types import SimpleNamespace


def test_extracts_skills_salary_experience():
    fields = extract_job_fields(
        {
            "job_title": "Business Analyst",
            "location": "Bengaluru, India",
            "description_text": (
                "Need 2-4 years experience with SQL, Excel, Power BI and stakeholder "
                "management. Compensation 10-12 LPA. Hybrid role."
            ),
        }
    )
    assert "Sql" in fields["skills"] or "SQL" in [s.upper() for s in fields["skills"]]
    assert fields["experience_min"] == 2
    assert fields["experience_max"] == 4
    assert fields["lpa_min"] == 10.0
    assert fields["work_mode"] == "hybrid"


def test_qc_flags_invalid_url():
    job = SimpleNamespace(
        job_title="Analyst",
        company_name="Acme",
        canonical_url="about:blank",
        description_text="x" * 80,
        last_seen_at=None,
        posted_at=None,
        first_seen_at=None,
    )
    report = validate_job_record(job)  # type: ignore[arg-type]
    assert "invalid_url" in report["issues"]
    assert report["portal_status"] == "qc_failed"
