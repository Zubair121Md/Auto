# Deploy ApplyPilot AI (Supabase + host)

## What I need from you to finish cloud deploy

Send these (chat is fine; rotate passwords if you paste them in clear text):

1. **Supabase Database URI**  
   Supabase → Project Settings → Database → Connection string → **URI**  
   Prefer **Session mode** pooler for a long-running API.

2. **Frontend host URL** you’ll use (e.g. `https://applypilot.vercel.app`) so we can set CORS.

3. **Where to run the API** (pick one):
   - Railway
   - Render
   - Fly.io
   - Your own VPS

4. Optional later:
   - `SUPABASE_URL` + `SUPABASE_ANON_KEY` (for Storage)
   - `OPENAI_API_KEY` if you want hosted AI

I cannot create your Supabase project or push to Railway/Vercel without your account login / tokens.

---

## Recommended layout

| Piece | Service |
|---|---|
| Postgres | **Supabase** |
| API (FastAPI) | Railway / Render / Fly |
| Frontend (Vite/React) | Vercel / Netlify |
| Resume files | API disk volume **or** Supabase Storage (next) |

---

## Supabase setup (you)

1. Create a free Supabase project.
2. Copy the Database URI into `DATABASE_URL`.
3. From your machine (or CI):

```bash
cd backend
alembic upgrade head
```

4. Confirm tables exist in Supabase Table Editor.

---

## API deploy (Docker)

```bash
docker build -f Dockerfile.api -t applypilot-api .
docker run --env-file .env -p 8000:8000 applypilot-api
```

Set at least: `DATABASE_URL`, `APP_CORS_ORIGINS`, `APP_ENV=production`, `APP_HOST=0.0.0.0`.

---

## Frontend deploy

```bash
cd frontend
# Point API calls at your deployed API — set VITE_API_BASE if you add it,
# or keep same-origin reverse proxy.
npm run build
```

For Vercel: deploy `frontend/` and set rewrites `/api/*` and `/health` to the API URL.

---

## Timer / polite pacing (what we do and don’t do)

**We do**
- Gap between calls to the same permitted API (`SOURCE_REQUEST_GAP_SECONDS`, default 8s)
- Scheduled Remotive search every N minutes (default 60, minimum 15)
- Human approval before any final application submit

**We do not**
- Bypass CAPTCHA / MFA / bot detection
- Scrape LinkedIn / Naukri / Indeed behind login
- Add stealth browsers or “look human” evasion tricks

Manual import remains the path for those portals.

---

## Local → Supabase smoke test

```bash
# .env DATABASE_URL=<supabase uri>
source .venv/bin/activate
cd backend && alembic upgrade head
uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
curl http://127.0.0.1:8000/health
curl http://127.0.0.1:8000/api/v1/settings
```
