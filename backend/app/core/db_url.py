"""Normalize database URLs for SQLAlchemy + psycopg (incl. Supabase)."""

from __future__ import annotations

import os
import re
from urllib.parse import parse_qsl, quote, unquote, urlencode, urlparse, urlunparse

# Direct db.<ref>.supabase.co is IPv6-only; Render often cannot reach it.
# Map known projects to their Session pooler host (IPv4).
KNOWN_SUPABASE_POOLERS = {
    "piaezmpljbabdojmfejs": "aws-1-ap-northeast-1.pooler.supabase.com",
}


def normalize_database_url(url: str, pooler_host: str | None = None) -> str:
    if not url:
        return url
    # Supabase / Heroku often provide postgres:// — SQLAlchemy wants postgresql://
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://") :]
    # Prefer psycopg v3 driver
    if url.startswith("postgresql://") and "+psycopg" not in url:
        url = "postgresql+psycopg://" + url[len("postgresql://") :]
    if url.startswith("postgresql+psycopg2://"):
        url = "postgresql+psycopg://" + url[len("postgresql+psycopg2://") :]

    parsed = urlparse(url)
    host = parsed.hostname or ""

    # Rewrite IPv6-only direct hosts → Session pooler (IPv4)
    match = re.fullmatch(r"db\.([a-z0-9]+)\.supabase\.co", host)
    if match:
        project_ref = match.group(1)
        target_pooler = (
            pooler_host
            or os.getenv("SUPABASE_POOLER_HOST")
            or KNOWN_SUPABASE_POOLERS.get(project_ref)
        )
        if not target_pooler:
            raise ValueError(
                "Supabase direct host db.*.supabase.co is IPv6-only and fails on Render. "
                "Set DATABASE_URL to the Session pooler URI, or set SUPABASE_POOLER_HOST "
                "(e.g. aws-1-ap-northeast-1.pooler.supabase.com)."
            )

        username = unquote(parsed.username or "postgres")
        password = unquote(parsed.password or "")
        # Pooler expects postgres.<project_ref>
        if username == "postgres":
            username = f"postgres.{project_ref}"
        elif not username.startswith("postgres."):
            username = f"postgres.{project_ref}"

        port = parsed.port or 5432
        userinfo = f"{quote(username, safe='')}:{quote(password, safe='')}"
        netloc = f"{userinfo}@{target_pooler}:{port}"
        parsed = parsed._replace(netloc=netloc)
        host = target_pooler

    # Supabase requires SSL
    if "supabase.co" in host:
        query = dict(parse_qsl(parsed.query, keep_blank_values=True))
        query.setdefault("sslmode", "require")
        parsed = parsed._replace(query=urlencode(query))

    return urlunparse(parsed)
