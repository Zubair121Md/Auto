from types import SimpleNamespace

from app.services.matching import _term_matches, score_role_against_job


def test_term_matches_case_insensitive_and_synonyms():
    blob = "we need a senior Business Analyst with excel and sql".lower()
    assert _term_matches("analyst", blob)
    assert _term_matches("Analyst", blob)
    assert _term_matches("business analyst", blob)
    assert _term_matches("BA", "hiring a ba for reporting".lower())


def test_score_hits_analyst_regardless_of_casing():
    role = SimpleNamespace(
        name="Business Analyst",
        slug="business-analyst",
        must_have_keywords_json=["Analyst", "SQL"],
        required_skills_json=["Excel"],
        preferred_skills_json=[],
        exclude_keywords_json=[],
        locations_json=["India", "Remote"],
        target_lpa_min=8,
        target_lpa_max=14,
        accept_below_target=False,
    )
    result = score_role_against_job(
        role,  # type: ignore[arg-type]
        {
            "job_title": "ANALYST - Operations",
            "company_name": "Acme",
            "location": "Bengaluru, India",
            "description_text": "Need sql and excel. Compensation 10 LPA.",
        },
    )
    assert result.score > 40
    assert any("Keyword" in s for s in result.strengths)
