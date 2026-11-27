from app.utils.lpa import compare_lpa_to_target, extract_lpa_from_text


def test_extract_lpa_range():
    text = "Compensation: 8-12 LPA based on experience"
    result = extract_lpa_from_text(text)
    assert result is not None
    assert result.min_lpa == 8.0
    assert result.max_lpa == 12.0


def test_extract_single_lpa():
    result = extract_lpa_from_text("CTC 10 LPA")
    assert result is not None
    assert result.min_lpa == 10.0
    assert result.max_lpa == 10.0


def test_extract_inr_to_lpa():
    result = extract_lpa_from_text("Salary: ₹12,00,000 per annum")
    assert result is not None
    assert result.min_lpa == 12.0


def test_compare_match():
    fit = compare_lpa_to_target(
        "Role pays 9-11 LPA",
        target_min=8.0,
        target_max=14.0,
    )
    assert fit.status == "match"


def test_compare_below_target():
    fit = compare_lpa_to_target(
        "Package: 4-5 LPA",
        target_min=8.0,
        target_max=14.0,
    )
    assert fit.status == "below_target"


def test_compare_missing_jd():
    fit = compare_lpa_to_target(
        "Great culture and benefits",
        target_min=8.0,
        target_max=14.0,
    )
    assert fit.status == "missing_jd"
