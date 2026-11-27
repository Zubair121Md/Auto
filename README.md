# ApplyPilot AI

Personal job-search workspace: discover jobs, score matches, prepare truthful application materials, pause for your review, then upload only after you approve. Edits you make are learned and reused on later applications.

**Core rule:** research and preparation can be automated. Final submission always waits for you.

## What’s working (Phase 1)

- FastAPI backend with `/health`
- React + TypeScript + Vite frontend shell
- PostgreSQL + Alembic bootstrap migration
- Docker Compose file for Postgres (optional)
- Human-approval policy flag wired into config and health

## Prerequisites

- Python 3.11+ (tested on 3.13)
- Node.js 20+
- PostgreSQL 14+ **or** Docker Desktop (for `docker compose up -d db`)

This machine was set up with Homebrew PostgreSQL 17 when Docker was unavailable.

## Quick start (macOS / Linux)

```bash
# 1) Database — pick one
# Option A: Docker
docker compose up -d db

# Option B: local Homebrew Postgres already running
# createuser/createdb already documented in IMPLEMENTATION_STATUS.md if needed

# 2) Environment
cp .env.example .env
# edit DATABASE_URL if your password/host differs

# 3) Backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
cd backend && alembic upgrade head && cd ..
uvicorn app.main:app --reload --app-dir backend --host 127.0.0.1 --port 8000

# 4) Frontend (second terminal)
cd frontend
npm install
npm run dev
```

Open http://127.0.0.1:5173 — the dashboard calls `/health` on the API.

## Windows (PowerShell)

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
cd backend; alembic upgrade head; cd ..
uvicorn app.main:app --reload --app-dir backend --host 127.0.0.1 --port 8000

# second terminal
cd frontend
npm install
npm run dev
```

## Tests

```bash
source .venv/bin/activate
cd backend && pytest
cd ../frontend && npm run build
```

## Submission + learn-from-edits (product policy)

These behaviors are required by design and will be implemented in Phases 5–8:

1. When an application is ready, you get a **review message** — nothing is uploaded yet.
2. After you **approve**, the system proceeds with the permitted upload/submit path.
3. If you **edit** documents or answers, those corrections are stored as preferences and applied to remaining applications in the queue.

See `PROJECT_PLAN.md` and `IMPLEMENTATION_STATUS.md`.

## Deploy (Supabase)

See **[DEPLOY.md](DEPLOY.md)**. Point `DATABASE_URL` at your Supabase URI, run `alembic upgrade head`, then deploy API + frontend with Docker / Railway / Vercel.

Polite request gaps + scheduled Remotive search are built in (`SOURCE_REQUEST_GAP_SECONDS`, `SCHEDULER_INTERVAL_MINUTES`). These respect rate limits — they are **not** bot-detection evasion.

## Security notes

- Do not commit `.env` or real API keys.
- Bind to localhost for local development.
- Never bypass CAPTCHA, MFA, or site terms. Prefer official/permitted access only.
