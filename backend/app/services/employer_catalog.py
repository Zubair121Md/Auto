"""Load and sync the curated employer career-page catalog.

Sources:
- greenhouse_boards.csv (mherzog4 / user export — thousands of Greenhouse tokens)
- boards.seed.json (Ashby + Lever + India-priority Greenhouse from mherzog4 seed)
- employer_boards.json (legacy / RSS extras)
"""

from __future__ import annotations

import csv
import json
from pathlib import Path
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.employer import EmployerBoard

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
CSV_PATH = DATA_DIR / "greenhouse_boards.csv"
SEED_PATH = DATA_DIR / "boards.seed.json"
JSON_PATH = DATA_DIR / "employer_boards.json"


def _title_from_token(token: str) -> str:
    return token.replace("-", " ").replace("_", " ").strip().title() or token


def load_all_seed_rows() -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    seen: set[tuple[str, str]] = set()

    def add(
        ats: str,
        token: str,
        company: str | None = None,
        url: str | None = None,
        region: str = "global",
        priority: int = 200,
    ) -> None:
        token = (token or "").strip()
        ats = (ats or "").strip().lower()
        if not token or not ats:
            return
        key = (ats, token.lower())
        if key in seen:
            return
        seen.add(key)
        if url is None:
            if ats == "greenhouse":
                url = f"https://boards.greenhouse.io/{token}"
            elif ats == "lever":
                url = f"https://jobs.lever.co/{token}"
            elif ats == "ashby":
                url = f"https://jobs.ashbyhq.com/{token}"
        rows.append(
            {
                "company_name": company or _title_from_token(token),
                "ats_type": ats,
                "board_token": token,
                "career_url": url,
                "region_hint": region,
                "enabled": True,
                "crawl_priority": priority,
            }
        )

    if CSV_PATH.exists():
        with CSV_PATH.open(newline="", encoding="utf-8", errors="replace") as fh:
            for item in csv.DictReader(fh):
                token = (item.get("token") or "").strip()
                if not token:
                    continue
                board_url = (item.get("board_url") or "").strip() or None
                add("greenhouse", token, url=board_url, region="global", priority=300)

    if SEED_PATH.exists():
        seed = json.loads(SEED_PATH.read_text(encoding="utf-8"))
        for token in seed.get("ashby") or []:
            add("ashby", token, region="global", priority=120)
        for token in seed.get("lever") or []:
            add("lever", token, region="global", priority=120)
        for token in seed.get("greenhouse_priority_india") or []:
            add("greenhouse", token, region="india", priority=50)

    if JSON_PATH.exists():
        for item in json.loads(JSON_PATH.read_text(encoding="utf-8")):
            ats = str(item.get("ats_type") or "").lower()
            token = str(item.get("board_token") or "")
            region = str(item.get("region_hint") or "global")
            priority = 80 if region == "india" else 250
            if ats == "rss":
                priority = 90
            add(
                ats,
                token,
                company=item.get("company_name"),
                url=item.get("career_url"),
                region=region,
                priority=priority,
            )

    return rows


def sync_employer_catalog(db: Session) -> dict[str, int]:
    seed = load_all_seed_rows()
    existing = {(e.ats_type, e.board_token): e for e in db.query(EmployerBoard).all()}
    created = 0
    updated = 0
    for item in seed:
        key = (item["ats_type"], item["board_token"])
        row = existing.get(key)
        if row:
            row.company_name = item.get("company_name") or row.company_name
            row.career_url = item.get("career_url") or row.career_url
            row.region_hint = item.get("region_hint") or row.region_hint
            row.crawl_priority = int(item.get("crawl_priority") or row.crawl_priority)
            row.enabled = bool(item.get("enabled", True))
            updated += 1
        else:
            db.add(
                EmployerBoard(
                    company_name=item["company_name"],
                    ats_type=item["ats_type"],
                    board_token=item["board_token"],
                    career_url=item.get("career_url"),
                    region_hint=item.get("region_hint") or "global",
                    enabled=True,
                    crawl_priority=int(item.get("crawl_priority") or 200),
                )
            )
            created += 1
        if (created + updated) % 500 == 0:
            db.flush()
    db.commit()
    total = db.query(EmployerBoard).count()
    enabled = db.query(EmployerBoard).filter(EmployerBoard.enabled.is_(True)).count()
    gh = db.query(EmployerBoard).filter(EmployerBoard.ats_type == "greenhouse").count()
    return {
        "created": created,
        "updated": updated,
        "total": total,
        "enabled": enabled,
        "greenhouse": gh,
        "seed_rows": len(seed),
    }


def list_employers(
    db: Session,
    *,
    ats_type: Optional[str] = None,
    region: Optional[str] = None,
    enabled: Optional[bool] = None,
    limit: int = 100,
    offset: int = 0,
) -> list[EmployerBoard]:
    q = db.query(EmployerBoard)
    if ats_type:
        q = q.filter(EmployerBoard.ats_type == ats_type)
    if region:
        q = q.filter(EmployerBoard.region_hint.ilike(f"%{region}%"))
    if enabled is not None:
        q = q.filter(EmployerBoard.enabled.is_(enabled))
    return (
        q.order_by(EmployerBoard.crawl_priority.asc(), EmployerBoard.company_name.asc())
        .offset(offset)
        .limit(limit)
        .all()
    )


def employer_stats(db: Session) -> dict[str, Any]:
    total = db.query(EmployerBoard).count()
    if total == 0:
        sync_employer_catalog(db)
        total = db.query(EmployerBoard).count()
    enabled = db.query(EmployerBoard).filter(EmployerBoard.enabled.is_(True)).count()
    by_ats: dict[str, int] = {}
    for ats, _id in db.query(EmployerBoard.ats_type, EmployerBoard.id).all():
        by_ats[ats] = by_ats.get(ats, 0) + 1
    ok = db.query(EmployerBoard).filter(EmployerBoard.last_status == "ok").count()
    errors = db.query(EmployerBoard).filter(EmployerBoard.last_status == "error").count()
    return {
        "total": total,
        "enabled": enabled,
        "by_ats": by_ats,
        "last_ok": ok,
        "last_error": errors,
    }
