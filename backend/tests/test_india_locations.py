from app.utils.india_locations import is_india_eligible_job, location_is_foreign_remote


def test_rejects_us_remote():
    assert not is_india_eligible_job("Remote - US")
    assert location_is_foreign_remote("Remote - US")
    assert not is_india_eligible_job("United States", "fully remote")


def test_rejects_bare_remote():
    assert not is_india_eligible_job("Remote")
    assert not is_india_eligible_job("Remote worldwide")
    # Generic India remote is NOT enough — must name Hyd or Bangalore
    assert not is_india_eligible_job("Remote - India")
    assert not is_india_eligible_job("India / Remote")
    assert not is_india_eligible_job("Remote", "This role is based in India.")


def test_accepts_hyderabad_bangalore_only():
    assert is_india_eligible_job("Bangalore, India")
    assert is_india_eligible_job("Bengaluru")
    assert is_india_eligible_job("Hyderabad")
    assert is_india_eligible_job("Hyderabad, Telangana")
    assert is_india_eligible_job("London; Bengaluru")
    # Stripe-style office location
    assert is_india_eligible_job("Bengaluru")
    assert is_india_eligible_job(
        "",
        "Office location\nBengaluru\nEmployment type\nFull time",
    )
    assert is_india_eligible_job(
        "Remote",
        "This role is based in Bangalore.",
    )


def test_rejects_other_india_cities():
    assert not is_india_eligible_job("Mumbai, India")
    assert not is_india_eligible_job("Chennai")
    assert not is_india_eligible_job("Pune")
    assert not is_india_eligible_job("Delhi / NCR")
    assert not is_india_eligible_job("India")


def test_location_field_decides():
    assert not is_india_eligible_job("Indianapolis, IN")
    assert not is_india_eligible_job("Berlin", "Our team works with our Bangalore office")
    assert not is_india_eligible_job("Remote", "We have offices in the US and India")
    assert not is_india_eligible_job("Hyderabad, Pakistan")
