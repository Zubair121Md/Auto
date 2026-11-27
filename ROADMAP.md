# ApplyPilot product roadmap

## What we will NOT build
- LinkedIn / Naukri / Indeed **login scraping** or Playwright “look human” evasion
- CAPTCHA / MFA bypass
- Silent auto-submit by default

## Continuous discovery (24/7 scheduler)
| Provider | Status | Notes |
|---|---|---|
| Remotive | Available | Public API |
| Arbeitnow | Available | Public API |
| Greenhouse | Available | Public job board API |
| Lever | Available | Public postings API |
| Adzuna | Needs keys | Set `ADZUNA_APP_ID` / `ADZUNA_APP_KEY` |

## Phases
1. **Master profile + multi-source discovery** — done (role resumes, LPA, APIs, scheduler)
2. **AI matching / ranking** — rule engine live; richer AI when `AI_PROVIDER` configured
3. **Playwright form assist** — next; fills permitted forms, **pauses for approval**
4. **Tracking / reminders / interview prep**
5. **More official integrations** (Indeed publisher, etc.)

## Application modes
- **Semi-automatic (default):** find → match → prepare → **you approve** → submit
- **Automatic (optional):** only for explicitly permitted integrations; still no CAPTCHA bypass; can keep approval flag on
