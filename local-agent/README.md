# ApplyPilot local agent

Runs **on your Mac** with a visible Playwright browser. Used for assisted apply later (fill fields, pause for login/CAPTCHA). Sessions stay local.

## Setup

```bash
cd local-agent
npm install
npm run install:browsers
```

## Open a career page

```bash
npm run open
# or
npm run open -- "https://stripe.com/jobs/search?gh_jid=8401662"
```

## Rules

- No job-site passwords stored in the cloud
- No CAPTCHA / MFA bypass
- Final submit only after you approve in the dashboard (wired in later phases)

See `../IMPLEMENTATION_AUDIT.md` for the full V2 plan.
