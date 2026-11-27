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
| Local agent | Playwright worker + ATS adapters + verify | Live (run on Mac) |

### Reusable components

- `backend/app/services/application_service.py` — queue + approval gate
- `backend/app/models/application.py` — Application / ApplicationEvent / PreferenceMemory
- `backend/app/models/candidate.py` — profile, skills, experience, role profiles, resumes
- `backend/app/services/matching.py` + `extraction.py` — job fit + field hints
- `frontend/src/pages/ApplicationsPage.tsx` — human approval + full review panel
- `local-agent/` — worker, adapters, field detector/mapper, posting verify

### V2 pieces (status)

| V2 piece | Gap |
|---|---|
| `local-agent/` Playwright worker | **Done** (`npm run worker` / `assist`) |
| ATS form adapters (fill) | **Done** (Greenhouse, Lever, Ashby, Workday, SmartRecruiters, generic) |
| Generic field detector / mapper | **Done** (`fieldDetector` + `fieldMapper`) |
| AI answer generator | **Done** (OpenAI when `ai_provider=openai` + key; else RAG) |
| `agent_tasks` + worker register/heartbeat/next-task APIs | **Done** |
| Application review screen (all fields + answers) | **Done** (`ApplicationReviewPanel`) |
| Browser status panel in dashboard | **Done** (`BrowserAgentStatus`) |
| Workday / SmartRecruiters apply adapters | **Done** (best-effort assist; no password vault) |
| Crawl-time active posting check | **Done** (HTTP during crawl; Playwright via queued `verify_posting` + local worker) |

---

## Proposed file additions (incremental)

```text
local-agent/                 # runs on your Mac only
  package.json
  src/main.ts
  src/worker.ts
  src/assist.ts
  src/browser/browserManager.ts
  src/adapters/{greenhouse,lever,ashby,workday,smartrecruiters,generic}.ts
  src/form/{fieldDetector,fieldMapper,formFiller}.ts
  src/verify/verifyPosting.ts
  src/api/backendClient.ts

backend/app/
  api/routes/agent.py
  models/agent.py            # AnswerMemory, AgentTask, AgentWorker
  services/answer_generator.py
  services/agent_service.py
  services/posting_status.py

frontend/src/
  components/BrowserAgentStatus.tsx
  components/ApplicationReviewPanel.tsx
```

Do **not** replace existing job discovery, DB, or Applications tracker.

---

## Database migration plan

1. Application statuses map V2 stages onto existing statuses + `prepared_payload_json` / task `result_json`.
2. Tables: `answer_memory`, `agent_tasks`, `agent_workers` (migrations 0006–0007).
3. No storage of cookies, passwords, OTPs, or third-party session tokens.

---

## API integration plan

| Endpoint | Purpose |
|---|---|
| `POST /api/v1/agent/workers/register` | Local worker registers |
| `POST /api/v1/agent/workers/heartbeat` | Connected / busy / idle |
| `GET /api/v1/agent/workers/status` | Dashboard browser panel |
| `POST /api/v1/agent/tasks/next` | Poll next fill/verify task |
| `POST /api/v1/agent/tasks/verify-batch` | Queue Playwright posting checks |
| `POST /api/v1/agent/tasks/{id}/verify-result` | Apply active/expired result |
| `GET /api/v1/agent/review/{application_id}` | Full field + answer review |
| `POST /api/v1/agent/answers/suggest` | AI/RAG answer |
| Existing `/api/v1/applications/*` | Keep prepare / approve / mark-submitted |

Worker talks to Render over HTTPS; browser stays local.

---

## Risks & compatibility

| Risk | Mitigation |
|---|---|
| Site forbids automation | Adapter allowlist; pause on bot walls; no stealth plugins |
| Render can’t run headed browser | Worker is **local only** |
| False auto-submit | Final click only after you approve in the browser |
| Credential temptation | No UI for job-site passwords |
| LinkedIn / Naukri | Still unsupported for scrape/login automation |

---

## What “auto” means under V2

| Mode | Behavior |
|---|---|
| Semi-auto (default) | Discover → prepare → **you** open/approve → worker may fill → **you** submit |
| Assisted | Worker opens real ATS page, fills known fields from profile/resume, pauses for login/CAPTCHA |
| Not allowed | Store job-site passwords, CAPTCHA farms, stealth evasion, mass unattended submit |

---

## How to run the local piece

```bash
cd local-agent
npm install && npm run install:browsers
# BACKEND_API_URL=https://your-render-api.onrender.com
npm run worker
```

Employer crawl skips HTTP-inactive listings and queues Playwright verify tasks for the worker.
