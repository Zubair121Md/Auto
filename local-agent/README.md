# ApplyPilot local agent

Runs **on your Mac** with a visible Playwright browser. Sessions stay local.

## Setup

```bash
cd local-agent
npm install
npm run install:browsers
cp .env.example .env
# set BACKEND_API_URL=http://127.0.0.1:8000  (or your Render URL)
```

## Open a career page

```bash
npm run open -- "https://stripe.com/jobs/search?gh_jid=8401662"
```

## Assist apply (RAG + answer memory)

1. Web app: Jobs → **Prepare application**
2. Applications → **Assist apply** (queues a task) — copy application id if needed
3. Locally:

```bash
npm run assist -- <application-uuid>
# or claim next queued task:
npm run assist
```

Flow:

- Opens the real listing in Chromium
- Fills name / email / phone / city when found
- Extra questions → RAG over profile + resumes + saved answers
- If unsure → asks you in the terminal → **saves the answer for later apps**
- **Never auto-submits** — you review and click submit

## Rules

- No job-site passwords in the cloud
- No CAPTCHA / MFA bypass
- You always own the final submit

See `../IMPLEMENTATION_AUDIT.md`.
