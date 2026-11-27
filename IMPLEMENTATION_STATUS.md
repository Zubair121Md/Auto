# Implementation status

Source of truth: `PROJECT_PLAN.md`.

## Product commitments

| Behavior | Status |
|---|---|
| Pause for approval before upload | **Done** — Applications `USER_REVIEW` → Approve → mark submitted |
| Learn from edits → apply to rest | **Done** — PreferenceMemory on application edits |
| Different resume per role + LPA targets | Phase 2 done |
| Job sources + locations + role/LPA match | Phase 3 done (case-insensitive + synonyms) |

## Where jobs come from (honest)

| Source | Status | How you get jobs |
|---|---|---|
| Remotive / Arbeitnow / Greenhouse / Lever | **Available** | Continuous discovery (official APIs) |
| Adzuna | Config keys | `ADZUNA_APP_ID` + `ADZUNA_APP_KEY` → India (`in`) |
| Manual URL / paste | **Available** | Any listing including Naukri/LinkedIn paste |
| Naukri / LinkedIn continuous scrape | **Unavailable** | Terms / bot protections — Playwright does not change this |
| Indeed | Requires config | Prefer Adzuna or paste |

Locations: Jobs UI defaults to **India** (cities + remote aliases). Role tracks also prefer India.

---

## Phase checklist

- [x] Phase 0–1 foundation
- [x] Phase 2 profile + role resumes + LPA
- [x] Phase 3 jobs workspace (import, multi-source, dedupe, filters, match)
- [x] Deploy prep: Supabase-ready DB URL, Docker API/web, polite timer, DEPLOY.md
- [x] Phase 4 matching polish (case-insensitive + synonym terms, India market)
- [x] Phase 5–6 learn-from-edits + Applications tracker
- [x] Phase 7 official APIs (Greenhouse, Lever, Arbeitnow, Adzuna)
- [x] Phase 8 approval gate (USER_REVIEW → READY_TO_APPLY → SUBMITTED_BY_USER)
- [x] Employer career pages (500+) — Greenhouse / Lever / Ashby / RSS catalog + batch crawler
- [x] Extraction + QC + portal approve → publish live listings
- [x] Phase 8b kickoff — `IMPLEMENTATION_AUDIT.md` + `local-agent/` Playwright scaffold (V2 idea)
- [x] Phase 8c — RAG answer memory + agent tasks + Assist apply (local fill, save manual Q&A)
- [ ] Phase 9 polish / analytics depth
