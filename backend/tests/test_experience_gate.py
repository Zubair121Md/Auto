from app.utils.experience_gate import is_junior_experience_job, parse_experience_years


def test_parses_six_plus_years():
    mn, mx = parse_experience_years(
        "Data Insights Specialist",
        "Minimum requirements\n- 6+ years of experience in business systems analysis",
    )
    assert mn == 6
    assert mx is None
    assert not is_junior_experience_job(
        "Data Insights Specialist",
        "Minimum requirements\n- 6+ years of experience in business systems analysis",
    )


def test_accepts_zero_to_two():
    assert is_junior_experience_job(
        "Junior Analyst",
        "Looking for 0-2 years of experience. Fresher friendly.",
    )
    assert is_junior_experience_job(
        "Business Analyst",
        "1-2 years experience with SQL and Excel.",
    )
    assert is_junior_experience_job("Software Engineering Intern", "Campus hire internship.")


def test_rejects_mid_and_senior_ranges():
    assert not is_junior_experience_job(
        "Business Analyst",
        "Need 2-4 years experience with SQL.",
    )
    assert not is_junior_experience_job(
        "Engineer",
        "3-8+ years experience in Data Analysis, BIE, or Technical Customer Advisory roles",
    )
    assert not is_junior_experience_job("Senior Software Engineer", "Build APIs in Python.")
