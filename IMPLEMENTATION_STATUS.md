# Implementation status

Source of truth: `PROJECT_PLAN.md`.

## Product commitments

| Behavior | Status |
|---|---|
| Pause for approval before upload | Phase 1 flag; Phase 8 submit flow |
| Learn from edits → apply to rest | Planned Phase 5–8 |
| Different resume per role + LPA targets | Phase 2 done |
| Job sources + locations + role/LPA match | **Phase 3 done** |

## Where jobs come from (honest)

| Source | Status | How you get jobs |
|---|---|---|
| Manual URL / paste | **Available** | Paste Naukri / LinkedIn / Indeed / career-page URL + JD |
| Remotive public API | **Available** | One-click search (remote/worldwide) |
| Company career pages | Manual import | Paste URL/JD |
| Naukri | Manual import | No unofficial scrape — paste listings |
| LinkedIn Jobs | Manual import | No unofficial scrape — paste listings |
| Indeed | Requires config | Publisher API later, or paste now |
| Adzuna | Requires config | Needs your API keys |
| Cisco / Glassdoor / Wellfound | Manual import | Paste listings |

Locations (India, Remote, US, Canada, UAE) are set per **role track** in Profile and used when scoring jobs.

---

## Phase checklist

- [x] Phase 0–1 foundation
- [x] Phase 2 profile + role resumes + LPA
- [x] Phase 3 jobs workspace (import, Remotive, dedupe, filters, match)
- [x] Deploy prep: Supabase-ready DB URL, Docker API/web, polite timer, DEPLOY.md
- [ ] Phase 4 matching/AI polish
- [ ] Phase 5 documents + learn-from-edits
- [ ] Phase 6 tracker
- [ ] Phase 7 more official APIs (Adzuna etc.)
- [ ] Phase 8 approval → upload assistance
- [ ] Phase 9 polish
