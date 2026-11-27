# Implementation audit — Job Application Agent V2 → ApplyPilot

Source idea: `JOB_APPLICATION_AGENT_V2.md`  
Existing product: ApplyPilot AI (`Zubair121Md/Auto`)

## Verdict

**Yes — we can build this direction.** It matches ApplyPilot’s principles:

- Discover + match on Render/Vercel (already live)
- **Local Playwright** on your Mac for form assist (not on Render)
- You log in / CAPTCHA / MFA yourself
- **Explicit approve before submit** — no password vault for job sites, no CAPTCHA bypass

This is **not** “give ID + password and it applies everywhere.” It is **browser-assisted fill + you approve**.

---

## Current architecture (reuse)

| Layer | Stack | Status |
|---|---|---|
| Frontend | React + Vite + TanStack Query → Vercel | Live |
| Backend | FastAPI → Render | Live |
| DB | PostgreSQL (Supabase pooler) + Alembic | Live |
| Discovery | Remotive, Arbeitnow, Greenhouse, Lever, Ashby, Adzuna, RSS + ~6k board catalog | Live |
| Matching | Role tracks, LPA, India cities, synonyms | Live |
| Applications | Prepare → `USER_REVIEW` → Approve → mark submitted + PreferenceMemory | Live |
| Profile / resumes | Candidate profile, role profiles, resume upload | Live |
| Portal | QC + approve-to-publish | Live |

### Reusable components

- `backend/app/services/application_service.py` — queue + approval gate
- `backend/app/models/application.py` — Application / ApplicationEvent / PreferenceMemory
- `backend/app/models/candidate.py` — profile, skills, experience, role profiles, resumes
- `backend/app/services/matching.py` + `extraction.py` — job fit + field hints
- `frontend/src/pages/ApplicationsPage.tsx` — human approval UI (extend into full review)
- Integrations for Greenhouse / Lever / Ashby URLs (adapters for *discovery*; apply adapters are new)

### Missing vs V2 spec

| V2 piece | Gap |
|---|---|
| `local-agent/` Playwright worker | **Not started** |
| ATS form adapters (fill) | Missing (we only have discovery APIs) |
| Generic field detector / mapper | Missing |
| AI answer generator | Missing (`ai_provider` still `none`) |
| `agent_tasks` + worker register/heartbeat/next-task APIs | Missing |
| Application review screen (all fields + answers) | Partial (notes + approve only) |
| Browser status panel in dashboard | Missing |
| Workday / SmartRecruiters apply adapters | Missing |

---

## Proposed file additions (incremental)

```text
local-agent/                 # NEW — runs on your Mac only
  package.json
  src/main.ts
  src/browser/browserManager.ts
  src/adapters/{greenhouse,lever,ashby,generic}.ts
  src/form/{fieldDetector,fieldMapper,formFiller}.ts
  src/api/backendClient.ts
  .env.example
  README.md

backend/app/
  api/routes/agent.py        # worker register / tasks / heartbeat
  models/agent_task.py
  services/answer_generator.py
  services/worker_manager.py

frontend/src/
  pages/AgentSettingsPage.tsx
  components/BrowserAgentStatus.tsx
  components/ApplicationReviewPanel.tsx
```

Do **not** replace existing job discovery, DB, or Applications tracker.

---

## Database migration plan

1. Extend `applications.status` with V2 states (`BROWSER_OPENED`, `FORM_FILLING`, `AWAITING_APPROVAL`, `CAPTCHA_REQUIRED`, …) **or** map them onto existing statuses + `prepared_payload_json.agent_stage`.
2. New tables: `agent_tasks`, `application_answers` (preferred over stuffing everything into JSON long-term).
3. No storage of cookies, passwords, OTPs, or third-party session tokens.

---

## API integration plan

| Endpoint | Purpose |
|---|---|
| `POST /api/v1/agent/workers/register` | Local worker gets short-lived token |
| `POST /api/v1/agent/workers/heartbeat` | Connected / busy / idle |
| `GET /api/v1/agent/tasks/next` | Poll next fill task |
| `POST /api/v1/agent/tasks/{id}/status` | Progress + pause reasons |
| Existing `/api/v1/applications/*` | Keep prepare / approve / mark-submitted |

Worker talks to Render over HTTPS; browser stays local.

---

## Risks & compatibility

| Risk | Mitigation |
|---|---|
| Site forbids automation | Adapter allowlist; pause on bot walls; no stealth plugins |
| Render can’t run headed browser | Worker is **local only** |
| False auto-submit | Final click only after dashboard **Approve and submit** |
| Credential temptation | No UI for job-site passwords (V2 §16/E) |
| LinkedIn / Naukri | Still unsupported for scrape/login automation |

---

## Recommended phases (adapted)

| Phase | Work | Depends on |
|---|---|---|
| **A (this deliverable)** | Audit + local worker opens persistent Chromium | — |
| **B** | Agent task APIs + worker poll + “Assist apply” button | A |
| **C** | Greenhouse/Lever form fill on mock pages + pause on login | B |
| **D** | Application review UI + AI answers (when AI key set) | C |
| **E** | India ATS focus + history / diagnostics | D |

---

## What “auto” means under V2

| Mode | Behavior |
|---|---|
| Semi-auto (default) | Discover → prepare → **you** open/approve → worker may fill → **you** submit |
| Assisted | Worker opens real ATS page, fills known fields from profile/resume, pauses for login/CAPTCHA |
| Not allowed | Store job-site passwords, CAPTCHA farms, stealth evasion, mass unattended submit |

---

## First technical milestone

1. This audit (done).
2. `local-agent` that launches a visible Chromium with a persistent profile.
3. Next: wire “Assist apply” on an Application in `READY_TO_APPLY` to open that job’s real URL in the local browser.
