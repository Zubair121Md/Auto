from app.core.db_url import normalize_database_url


def test_supabase_postgres_scheme_normalized():
    raw = "postgres://postgres.abc:secret@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"
    out = normalize_database_url(raw)
    assert out.startswith("postgresql+psycopg://")
    assert "pooler.supabase.com" in out


def test_already_psycopg_unchanged_driver():
    raw = "postgresql+psycopg://u:p@localhost:5432/db"
    assert normalize_database_url(raw) == raw


def test_supabase_adds_sslmode():
    raw = (
        "postgresql://postgres.piaezmpljbabdojmfejs:Zzuubbaaiirr%4012@"
        "aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres"
    )
    out = normalize_database_url(raw)
    assert out.startswith("postgresql+psycopg://")
    assert "sslmode=require" in out
    assert "%4012" in out


def test_rewrites_direct_ipv6_host_to_pooler():
    raw = (
        "postgresql://postgres:Zzuubbaaiirr%4012@"
        "db.piaezmpljbabdojmfejs.supabase.co:5432/postgres"
    )
    out = normalize_database_url(raw)
    assert "db.piaezmpljbabdojmfejs.supabase.co" not in out
    assert "aws-1-ap-northeast-1.pooler.supabase.com" in out
    assert "postgres.piaezmpljbabdojmfejs" in out
    assert "sslmode=require" in out
    assert "%4012" in out
