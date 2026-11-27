# Deploy ApplyPilot AI (Supabase + Render)

## Employer career pages (500+)

ApplyPilot ships a curated catalog of **Greenhouse / Lever / Ashby boards + RSS feeds**.

1. After deploy, open **Portal** → **Sync employer catalog** (or `POST /api/v1/employers/sync`).
2. **Crawl next 20 employers** rotates through boards politely (scheduler also runs this).
3. Extraction + QC run automatically; approve in the Portal queue → **Publish** to live listings.

This uses official ATS APIs and approved feeds — not LinkedIn/Naukri login scraping.

---

## Security first

You pasted API keys in chat. After deploy works, **rotate** them in Supabase → Project Settings → API Keys.

Never commit `.env`. Never put the secret key in the frontend.

---

## What you already have

| Item | Value |
|---|---|
| Project URL | `https://piaezmpljbabdojmfejs.supabase.co` |
| Publishable key | saved locally in `.env` as `SUPABASE_ANON_KEY` |
| Secret key | saved locally in `.env` as `SUPABASE_SERVICE_ROLE_KEY` |

## DATABASE_URL for Render (critical)

Supabase **direct** host `db.*.supabase.co` is **IPv6-only**. Render cannot reach it → `Network is unreachable` / `2406:da14:…`.

### Preferred: set pooler URI on Render

```text
DATABASE_URL=postgresql://postgres.piaezmpljbabdojmfejs:Zzuubbaaiirr%4012@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres
SUPABASE_POOLER_HOST=aws-1-ap-northeast-1.pooler.supabase.com
```

### Also OK: keep old direct URI

App auto-rewrites `db.piaezmpljbabdojmfejs.supabase.co` → Session pooler (IPv4), as long as
`SUPABASE_POOLER_HOST` is set (or the known project map in code).

After changing env vars: **Manual Deploy → Deploy latest commit** (do not rely on cache-only restart).

---

## What to do on Render (API)

### A. Create a Web Service

1. Go to [https://dashboard.render.com](https://dashboard.render.com)
2. **New → Web Service**
3. Connect GitHub → select **`Zubair121Md/Auto`**
4. Settings:

| Field | Value |
|---|---|
| Name | `applypilot-api` |
| Region | Singapore (or closest to you) |
| Runtime | **Docker** |
| Dockerfile path | `./Dockerfile.api` |
| Branch | `master` |
| Instance | Free (or Starter) |

### B. Environment variables on Render

Add these in **Environment**:

```text
APP_ENV=production
APP_HOST=0.0.0.0
APP_PORT=8000
APP_CORS_ORIGINS=https://YOUR-FRONTEND-URL

DATABASE_URL=postgresql://postgres.piaezmpljbabdojmfejs:YOUR_DB_PASSWORD@HOST:5432/postgres

SUPABASE_URL=https://piaezmpljbabdojmfejs.supabase.co
SUPABASE_ANON_KEY=your_publishable_key
SUPABASE_SERVICE_ROLE_KEY=your_secret_key

REQUIRE_USER_APPROVAL_BEFORE_SUBMIT=true
SOURCE_REQUEST_GAP_SECONDS=8
SCHEDULER_ENABLED=true
SCHEDULER_INTERVAL_MINUTES=60
SCHEDULER_DEFAULT_QUERY=python OR analyst OR developer
SCHEDULER_SEARCH_LIMIT=20
STORAGE_DIR=/app/storage
LOG_LEVEL=INFO
```

Notes:
- Paste the **real** Database URI into `DATABASE_URL` (app auto-normalizes `postgres://` → `postgresql+psycopg://`).
- After the frontend is live, set `APP_CORS_ORIGINS` to that exact HTTPS origin (comma-separate if multiple).
- Free Render disks are ephemeral — resume uploads may reset on restart until Supabase Storage is wired.

### C. Deploy

Click **Create Web Service**. Wait for build.  
Health check path: `/health`  
When green, open: `https://applypilot-api.onrender.com/health` (your URL may differ).

The Docker CMD already runs `alembic upgrade head` then starts uvicorn.

---

## Frontend on Vercel (https://auto-lovat-gamma.vercel.app)

API: `https://auto-6myx.onrender.com`

### Recommended (no CORS pain): proxy via `frontend/vercel.json`
1. On **Vercel** → Environment Variables:
   - **Delete** `VITE_API_BASE` (or set it to empty)
2. Redeploy Vercel so rewrites proxy `/api/*` and `/health` to Render.
3. On **Render** → Environment (still set this):
   ```text
   APP_CORS_ORIGINS=https://auto-lovat-gamma.vercel.app,http://localhost:5173
   ```
4. Redeploy Render after pulling latest (CORS defaults now include Vercel).

### Alternative: direct browser → Render
```text
VITE_API_BASE=https://auto-6myx.onrender.com
APP_CORS_ORIGINS=https://auto-lovat-gamma.vercel.app,http://localhost:5173
```
Both must be set; then redeploy both.

---

## Recommended split

| Piece | Where |
|---|---|
| Postgres | Supabase |
| API | **Render Web Service** (Docker / `Dockerfile.api`) |
| Frontend | Vercel **or** Render Static Site |
| Files | later: Supabase Storage |

---

## After API is live — checklist

1. `curl https://YOUR-API.onrender.com/health` → `"database":"connected"`
2. `curl https://YOUR-API.onrender.com/api/v1/settings`
3. In Supabase **Table Editor**, confirm tables (`candidate_profiles`, `jobs`, …)
4. Set CORS to your frontend URL
5. Rotate keys you pasted in chat

---

## Local smoke test (once you have DATABASE_URI)

```bash
# put URI in .env as DATABASE_URL=...
source .venv/bin/activate
cd backend && alembic upgrade head
uvicorn app.main:app --app-dir . --host 127.0.0.1 --port 8000
# from repo root use: uvicorn app.main:app --app-dir backend ...
```
