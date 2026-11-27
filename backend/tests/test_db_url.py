from app.core.db_url import normalize_database_url


def test_supabase_postgres_scheme_normalized():
    raw = "postgres://postgres.abc:secret@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"
    out = normalize_database_url(raw)
    assert out.startswith("postgresql+psycopg://")
    assert "pooler.supabase.com" in out


def test_already_psycopg_unchanged_driver():
    raw = "postgresql+psycopg://u:p@localhost:5432/db"
    assert normalize_database_url(raw) == raw
