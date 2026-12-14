# ApplyPilot local agent

Runs **on your Mac** with a visible **Playwright** browser (not Selenium). Sessions stay local.

## Simple Mac flow (one place each)

1. **Scrape / discover** — cloud API (Render) crawls Greenhouse/Lever/Ashby/Remotive/… into Jobs  
2. **One resume** — set `RESUME_PATH` in `.env` to your local PDF  
3. **One role assist** — Prepare → Queue fill → Chromium opens that job → Apply → fill → you Submit  

Optional on-device answers: build `scripts/apple-fm-suggest.swift`, set `APPLE_FM=true`.

## Setup (correct folder)

The agent is inside the repo — not on Desktop:

```bash
cd "/Users/zubairishaq/AUtomated jobs/local-agent"
npm install
npm run install:browsers
cp .env.example .env
# set BACKEND_API_URL=https://auto-6myx.onrender.com
```

## 24/7 worker (recommended)

Installs a macOS LaunchAgent that keeps the worker alive while you are logged in:

```bash
cd "/Users/zubairishaq/AUtomated jobs/local-agent"
npm run install:service
```

Logs: `data/logs/worker.log`  
Stop: `npm run uninstall:service`  
One-off foreground: `npm run worker`

After an employer crawl (or Dashboard → **Queue posting checks**), the API queues Playwright **verify_posting** tasks so this worker opens each listing and marks expired jobs inactive.

## Open a career page

```bash
npm run open -- "https://stripe.com/jobs/search?gh_jid=8401662"
```

## Assist apply (ATS adapters + RAG)

1. Web app: Jobs → **Prepare application**
2. Applications → **Assist apply** (queues a task)
3. Locally:

```bash
npm run assist -- <application-uuid>
# or claim next queued task:
npm run assist
# or leave the worker running
```

Adapters: Greenhouse, Lever, Ashby, Workday, SmartRecruiters, plus a generic field detector/mapper.

Flow:

- Opens the real listing in Chromium
- Detects ATS → clicks Apply when possible
- Fills mapped profile fields
- Extra questions → AI/RAG over profile + resumes + saved answers
- If unsure → asks you in the terminal → **saves the answer for later apps**
- **Never auto-submits** — you review and click submit

## Rules

- No job-site passwords in the cloud
- No CAPTCHA / MFA bypass
- You always own the final submit

See `../IMPLEMENTATION_AUDIT.md`.
