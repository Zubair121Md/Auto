# ApplyPilot AI — Cursor Build Plan

> **Product:** ApplyPilot AI  
> **Purpose:** A personal job-search workspace that discovers relevant opportunities, ranks them against a candidate profile, prepares truthful application materials, assists with permitted application forms, and tracks every application.  
> **Build approach:** Start with a reliable MVP. Add job-source integrations one at a time. Do not try to automate every job website on day one.

---

## 1. Product vision

Build a local-first web application that reduces repetitive job-search work without making unapproved or misleading applications.

The system should:

1. Maintain one verified candidate profile and reusable work-history details.
2. Search multiple permitted job sources and company career pages.
3. Normalize job listings into one consistent format.
4. Remove duplicates and expired listings where possible.
5. Score jobs against the candidate's skills, experience, education, location, salary and preferences.
6. Explain why a job is a strong or weak match.
7. Prepare a role-specific resume and cover-letter draft using only verified candidate information.
8. Help fill application forms where the website permits it.
9. Pause for candidate review before any final submission by default.
10. Track application status, deadlines, assessments, interviews and outcomes.
11. Provide useful dashboards and daily summaries.

**Core product principle:** Automate research, organization, matching and document preparation. Keep the candidate in control of account access, sensitive questions and final submission.

## 2. Initial user profile and job-search defaults

Seed the application with editable defaults. Treat every value as user-provided but **unverified until the user reviews and confirms it in the Profile page**.

### Target roles

- Business Analyst
- Data Analyst
- BI Analyst
- Python Developer
- AI / ML Engineer
- AI Automation Engineer

Allow the user to add, remove, prioritize and create role groups.

### Preferred locations

- India
- Remote
- United States
- Canada
- United Arab Emirates

These are search preferences, not a statement of work authorization. Add separate fields for work authorization and sponsorship requirements; leave them blank until the user enters them.

### Candidate details to support

- Integrated M.Tech in Computer Science and Engineering with Business Analytics, VIT Chennai, 2020–2025.
- CGPA: 7.78/10.
- Technical skills may include Python, SQL, Excel, Power BI, Tableau, FastAPI, React, Pandas, NumPy, machine-learning frameworks and databases. The user must be able to edit this list and set proficiency levels.
- Project/work example: pharmaceutical revenue intelligence platform involving invoice ingestion, flexible column mapping, reconciliation, entity/product matching, dashboards, exports and stakeholder/UAT support.
- Candidate-reported impact figures for this work: 84% reduction in manual data-entry workload and an 8% revenue increase maintained. Store these as claims requiring user confirmation before they are included in any generated document. Never silently change the meaning or present them as independently audited.
- Experience history must be editable, with organization, title, dates, employment type, responsibilities, evidence/notes and approved resume bullets.

Do not hard-code personal contact information, identity documents, passwords, date of birth or other sensitive data into source code. Enter those details securely through the application UI.

### Search defaults

- Employment: full-time, internship and contract can be independently enabled.
- Experience level: entry-level / 0–2 years by default, but configurable per role.
- Salary: configurable range; do not assume one range is suitable for every country or role.
- Work mode: remote, hybrid and on-site filters.
- Freshness: prioritize recently posted jobs, but allow older active listings.
- Exclusions: user-editable blocked companies, keywords and locations.

## 3. Main user journeys

### Journey A — Find jobs

1. User selects role group, locations, experience, salary and work mode.
2. User runs a search or enables a scheduled search.
3. Source connectors return job records from permitted sources.
4. The backend normalizes, validates and deduplicates the records.
5. The user sees a unified results list with source, posted date, location, salary when available and a direct link to the original listing.

### Journey B — Evaluate a job

1. User opens a job detail page.
2. The system extracts or accepts the job description.
3. The AI evaluates required skills, preferred skills, responsibilities, experience, education, location, work authorization and salary information.
4. The matching engine calculates a score and displays a transparent breakdown.
5. The user can mark the job as interested, not relevant, saved or excluded.

### Journey C — Prepare an application

1. User selects a job and clicks **Prepare application**.
2. The system generates a tailored resume draft from approved candidate facts and approved bullet points.
3. The system creates a cover-letter draft when requested.
4. Generated documents are saved as new versions; the original resume is never overwritten.
5. The user reviews the documents and confirms factual accuracy.
6. The application assistant can open the original application page and help populate compatible fields where permitted.
7. The system pauses before final submission. The user submits manually unless a specific integration is explicitly authorized and configured for submission.
8. The user records the submitted date and confirmation/reference number if available.

### Journey D — Track progress

1. Each job has one application record per candidate and requisition.
2. Status changes are recorded in an activity timeline.
3. The dashboard shows upcoming tasks, assessments and interviews.
4. The user can record recruiter contacts, notes, follow-up dates and outcomes.

## 4. Feature scope

### MVP — build these first

- Secure local profile and preferences.
- Resume upload and parsing for PDF and DOCX.
- Candidate profile editor with verified facts and approved resume bullets.
- Manual job entry by URL or pasted job description.
- At least one permitted job-discovery source integration, plus a generic company-career-page/manual import workflow.
- Unified job list and job detail page.
- Duplicate detection.
- Rule-based eligibility filters and explainable job-match scoring.
- AI job-description analysis using a configurable local model or optional hosted API.
- Resume and cover-letter draft generation using verified information only.
- Application tracker and activity timeline.
- Search and application dashboard.
- Export application tracker to CSV.
- Tests, logging, error handling and setup documentation.

### Phase 2 — integrations and productivity

- Add more source adapters after reviewing each source's official terms and permitted access methods.
- Add scheduled job searches and notifications.
- Add configurable role-specific search profiles.
- Add document templates and multiple resume variants.
- Add application-form assistance for supported, permitted forms.
- Add interview and assessment preparation workspace.
- Add calendar export or reminders.

### Phase 3 — advanced features

- Better semantic matching and candidate/job embeddings.
- Company research summaries using trustworthy public sources.
- Salary and skills trend summaries where reliable data is available.
- Email integration only after explicit user connection and permission.
- Optional cloud deployment with secure secrets management.
- Multi-user support only if there is a genuine requirement.

Do not build advanced features before the MVP is stable.

## 5. Non-goals and platform safeguards

This application is an assistant, not an uncontrolled mass-application bot.

- Do not bypass CAPTCHAs, MFA, bot detection, rate limits, login controls or paywalls.
- Do not scrape behind authentication or automate a site unless its terms and permitted access method allow it.
- Do not reverse-engineer private APIs or impersonate undocumented endpoints.
- Do not store portal passwords or session cookies in plaintext. Prefer the user's normal browser session and OS-protected storage where feasible.
- Do not submit applications automatically by default.
- Do not fabricate qualifications, years of experience, employment status, salary history, certifications, work authorization or answers to screening questions.
- Do not invent a recruiter, referral, contact detail or job requirement.
- Do not apply to a job that is closed, duplicated or explicitly excluded.
- Respect website terms, robots instructions where applicable, rate limits and user account restrictions.
- For each source, record its access method, permission/terms review date, allowed operations and integration status.
- If a source does not permit automated access, support user-provided URLs, manual import or an official integration instead.

**Default application policy:** The tool may prepare the application and fill allowed fields, but must stop at a clear review screen before the final Apply/Submit action.

## 6. Recommended technology stack

Keep the architecture understandable and avoid unnecessary microservices.

### Frontend

- React
- TypeScript
- Vite
- Tailwind CSS
- shadcn/ui or an equivalent accessible component library
- React Router
- TanStack Query for API state
- React Hook Form + Zod for forms and validation

### Backend

- Python 3.11 or newer, subject to dependency compatibility
- FastAPI
- Pydantic
- SQLAlchemy 2.x
- Alembic migrations
- PostgreSQL
- APScheduler for simple scheduled tasks in the first version
- Pytest and HTTPX for tests

### Browser and document support

- Playwright for permitted browser-assisted workflows and end-to-end tests
- PyMuPDF for PDF text extraction
- python-docx for DOCX reading and generation
- CSV / JSON import and export

### AI layer

Create a provider-neutral interface.

- Local option: Ollama with a model configured by the user.
- Optional hosted option: OpenAI API or another provider, configured with an environment variable.
- The application must still work for manual job entry, rule-based matching and tracking when no AI provider is configured.
- Never put API keys in frontend code or commit them to Git.

### Runtime

- Docker Compose for PostgreSQL and optional Ollama.
- Backend and frontend can run locally during development.
- Use environment variables for configuration.

## 7. Architecture

Use a modular monolith for the MVP.

```text
React + TypeScript frontend
          |
          | HTTP / JSON
          v
FastAPI backend
  |        |          |            |
  |        |          |            +-- Scheduler / notifications
  |        |          +--------------- AI provider interface
  |        +-------------------------- Job-source adapters
  +----------------------------------- Resume / application services
          |
          v
PostgreSQL database
          |
          +-- Local document storage
          +-- Optional Playwright browser assistance
```

Keep clear boundaries:

- `integrations`: fetch/import job information from sources.
- `services`: application business logic.
- `ai`: provider clients and structured AI tasks.
- `automation`: browser assistance only for permitted workflows.
- `models`: database entities.
- `schemas`: API request/response models.
- `api`: HTTP routes and validation.

## 8. Suggested repository structure

```text
ApplyPilot-AI/
├── PROJECT_PLAN.md
├── README.md
├── .gitignore
├── .env.example
├── docker-compose.yml
│
├── frontend/
│   ├── package.json
│   ├── index.html
│   └── src/
│       ├── app/
│       ├── components/
│       ├── pages/
│       │   ├── DashboardPage.tsx
│       │   ├── JobsPage.tsx
│       │   ├── JobDetailPage.tsx
│       │   ├── ProfilePage.tsx
│       │   ├── ResumeStudioPage.tsx
│       │   ├── ApplicationsPage.tsx
│       │   ├── ApplicationDetailPage.tsx
│       │   ├── AnalyticsPage.tsx
│       │   └── SettingsPage.tsx
│       ├── hooks/
│       ├── lib/
│       ├── services/
│       └── types/
│
├── backend/
│   ├── requirements.txt
│   ├── alembic.ini
│   ├── alembic/
│   ├── app/
│   │   ├── main.py
│   │   ├── core/
│   │   │   ├── config.py
│   │   │   ├── logging.py
│   │   │   └── security.py
│   │   ├── api/
│   │   │   └── routes/
│   │   ├── database/
│   │   ├── models/
│   │   ├── schemas/
│   │   ├── repositories/
│   │   ├── services/
│   │   ├── integrations/
│   │   │   ├── base.py
│   │   │   ├── manual_import.py
│   │   │   ├── company_career_page.py
│   │   │   └── sources/
│   │   ├── automation/
│   │   ├── ai/
│   │   ├── scheduler/
│   │   └── utils/
│   └── tests/
│
├── storage/
│   ├── resumes/
│   ├── generated_resumes/
│   └── cover_letters/
│
└── scripts/
```

Keep uploaded and generated documents outside publicly served frontend folders.

## 9. Database design

Use UUID primary keys, created/updated timestamps and appropriate indexes. Add Alembic migrations from the beginning.

### `candidate_profiles`

- `id`
- `full_name`
- `email`
- `phone` (optional)
- `city` (optional)
- `professional_summary`
- `education_json`
- `work_authorization_json` (user-confirmed only)
- `preferences_json`
- `created_at`, `updated_at`

### `skills`

- `id`
- `candidate_profile_id`
- `name`
- `category`
- `proficiency`
- `years_used` (optional; user-confirmed)
- `last_used` (optional)

### `experiences`

- `id`
- `candidate_profile_id`
- `organization`
- `job_title`
- `employment_type`
- `start_date`, `end_date`
- `description`
- `verified` (boolean)

### `experience_bullets`

- `id`
- `experience_id`
- `bullet_text`
- `evidence_note`
- `approved_for_resume` (boolean)
- `metrics_user_confirmed` (boolean)

### `resumes`

- `id`
- `candidate_profile_id`
- `file_name`
- `storage_path`
- `file_type`
- `parsed_text`
- `is_master_resume`
- `created_at`

### `jobs`

- `id`
- `source_name`
- `source_job_id` (nullable)
- `canonical_url`
- `company_name`
- `job_title`
- `location`
- `work_mode`
- `employment_type`
- `experience_min`, `experience_max`
- `salary_min`, `salary_max`, `salary_currency`
- `description_text`
- `posted_at`, `first_seen_at`, `last_seen_at`
- `status` (active, expired, unknown)
- `content_hash`
- `raw_source_metadata_json`

### `job_matches`

- `id`
- `job_id`
- `candidate_profile_id`
- `overall_score`
- `eligibility_status`
- `score_breakdown_json`
- `strengths_json`
- `gaps_json`
- `explanation`
- `created_at`

### `applications`

- `id`
- `job_id`
- `candidate_profile_id`
- `status`
- `applied_at`
- `resume_id`
- `cover_letter_path`
- `external_confirmation_id` (optional)
- `notes`
- `next_follow_up_at`
- `created_at`, `updated_at`

Add a unique constraint to prevent duplicate application records for the same candidate and job, while allowing the user to resolve genuinely distinct requisitions.

### `application_events`

- `id`
- `application_id`
- `event_type`
- `event_date`
- `description`
- `metadata_json`

### `search_profiles`

- `id`
- `candidate_profile_id`
- `name`
- `roles_json`
- `locations_json`
- `filters_json`
- `is_enabled`

### `source_integrations`

- `id`
- `source_name`
- `access_method`
- `permission_review_status`
- `permission_reviewed_at`
- `enabled`
- `configuration_json`

### `generated_documents`

- `id`
- `candidate_profile_id`
- `job_id` (nullable)
- `document_type`
- `storage_path`
- `version`
- `generation_metadata_json`
- `user_approved_at`
- `created_at`

## 10. Job-source integration strategy

Create a common adapter interface. Do not assume every platform exposes a public API or permits automated browsing.

Each connector should implement only the methods supported by its approved access method.

Example interface:

```python
from abc import ABC, abstractmethod
from typing import Iterable

class JobSourceAdapter(ABC):
    source_name: str

    @abstractmethod
    async def search_jobs(self, search_criteria: dict) -> Iterable[dict]:
        """Return normalized job records from a permitted source."""
        raise NotImplementedError
```

Normalized job shape:

```json
{
  "source_name": "company_careers",
  "source_job_id": "optional-source-id",
  "canonical_url": "https://example.com/careers/job/123",
  "company_name": "Example Company",
  "job_title": "Business Analyst",
  "location": "Bengaluru, India",
  "work_mode": "hybrid",
  "employment_type": "full_time",
  "experience_min": 0,
  "experience_max": 2,
  "salary_min": null,
  "salary_max": null,
  "salary_currency": null,
  "description_text": "Full job description...",
  "posted_at": null,
  "source_metadata": {}
}
```

### Integration order

1. Manual job URL / pasted description import — must work first.
2. Generic company career page integration for sites where access is permitted.
3. Official public APIs, feeds or partner integrations when actually available and authorized.
4. Additional platform-specific integrations only after reviewing the source's current terms and permitted access method.

Treat Indeed, Naukri, LinkedIn, Cisco and other named portals as requested sources, not as a promise that each one has an open API or permits automated scraping/application. The UI should show each connector as `Available`, `Manual import`, `Requires configuration` or `Unavailable`, with a brief reason.

Never invent API endpoints, credentials or integration permissions. Document the official source and review date for each connector.

## 11. Job matching engine

Use hard eligibility checks before calculating a ranking score. A high score must not hide a hard disqualifier.

### Stage 1 — eligibility checks

- Location and work-mode compatibility.
- Work authorization and sponsorship, only if the candidate has supplied verified answers and the job specifies a requirement.
- Required degree or mandatory qualification, if clearly specified.
- Experience requirements compared with confirmed experience.
- Job active/closed status.
- Candidate exclusions and duplicate application checks.

Return `eligible`, `potentially_eligible`, `not_eligible` or `unknown`. Explain the reason.

### Stage 2 — ranking score

Start with a transparent weighted score, then tune it with user feedback:

| Dimension | Initial weight |
|---|---:|
| Required skill overlap | 30% |
| Responsibilities / role alignment | 20% |
| Experience fit | 15% |
| Education / qualification fit | 10% |
| Preferred skills | 10% |
| Location / work-mode preference | 10% |
| Posting freshness | 5% |

Weights must be configurable. Missing information should be marked `unknown`, not automatically treated as a mismatch. Avoid false precision; show a score with its explanation and confidence.

Example display:

- Overall fit: 82/100
- Strong matches: Python, SQL, reporting, stakeholder coordination
- Potential gaps: tool X, industry-specific experience
- Eligibility: potentially eligible — sponsorship requirement not yet known
- Recommendation: review job description

Do not call a job `95% eligible` or guarantee an interview. Matching is an estimate, not a hiring prediction.

## 12. AI requirements

Create typed, validated AI tasks. The AI provider must return structured JSON that is validated with Pydantic before being saved.

### Job analysis output

- Summary of the role.
- Required skills.
- Preferred skills.
- Responsibilities.
- Experience range.
- Education requirements.
- Location and work mode.
- Salary details only when present in the source.
- Screening questions inferred from the listing, clearly marked as inferred.
- Candidate strengths and gaps.

### Resume generation rules

- Use only facts present in the verified profile, approved experience bullets or source resume.
- Never invent employers, job titles, dates, projects, degrees, certifications, tools, performance metrics or responsibilities.
- Do not alter the meaning of candidate-reported impact figures.
- Preserve a complete master resume and generate separate tailored versions.
- Highlight all substantive generated changes for user review.
- Avoid keyword stuffing and hidden text.
- Keep the resume readable, ATS-friendly and factually accurate.

### Cover-letter generation rules

- Use the job description and verified candidate facts.
- Do not invent knowledge of the employer or claim a referral.
- Avoid generic exaggerated claims.
- Keep a clear editable draft and source it to the relevant job.

### Screening question rules

- Draft answers only from confirmed profile facts.
- For unknown information, ask the user or leave blank; never guess.
- Clearly distinguish a suggested answer from a confirmed answer.

## 13. Application-assistance design

Build an explicit state machine:

```text
DISCOVERED
    -> SAVED
    -> MATCHED
    -> PREPARATION_PENDING
    -> DOCUMENTS_READY
    -> USER_REVIEW
    -> READY_TO_APPLY
    -> SUBMITTED_BY_USER
    -> ASSESSMENT / INTERVIEW / REJECTED / OFFER / WITHDRAWN
```

The application assistant should:

- Open the original job URL in a browser context controlled by the user.
- Detect supported form fields only on permitted sites.
- Map form labels to confirmed profile values.
- Show uncertain mappings for user correction.
- Never answer sensitive or legally significant questions without explicit user input.
- Never bypass a CAPTCHA, MFA or security control.
- Pause before final submission and clearly tell the user that the form has not been submitted.
- Save an audit record of what was prepared, what the user changed and when the user confirmed submission.

For unsupported sites, show the job URL, prepared documents and a copyable answer sheet instead of attempting automation.

## 14. Frontend pages and UI

Create a polished, responsive desktop-first SaaS dashboard. Use a consistent design system, clear typography, accessible contrast, loading states, empty states and error messages.

### Dashboard

- Jobs discovered today / this week.
- Strong matches.
- Saved jobs.
- Applications in progress.
- Upcoming assessments and interviews.
- Recent activity.
- A clear `Run job search` action.

### Jobs

- Search and filter controls.
- Job cards with title, company, location, work mode, source and posted date.
- Match score with a breakdown on click.
- Save, dismiss, mark interested and prepare application actions.
- Original source link always visible.

### Job detail

- Full job description.
- Extracted requirements.
- Fit explanation, strengths and gaps.
- Eligibility status.
- Duplicate and expiry warnings.
- Prepare application action.

### Profile

- Contact information.
- Education.
- Skills and proficiency.
- Experience and approved bullets.
- Work authorization and sponsorship preferences.
- Location and salary preferences.
- User confirmation controls for important fields.

### Resume Studio

- Upload PDF/DOCX master resume.
- Parse and review extracted facts.
- Choose a target job.
- Generate tailored resume draft.
- Compare against master resume.
- Download DOCX and PDF.
- Maintain version history.

### Applications

- Table and kanban views.
- Status, company, role, source, date and next action.
- Activity timeline.
- Notes and follow-up reminder.
- Export CSV.

### Analytics

- Jobs discovered vs saved vs applied.
- Applications by role, location and source.
- Stage conversion rates.
- Response and interview rates, based only on recorded applications.
- Time-to-response when dates are known.

### Settings

- AI provider and model.
- Job-source connector status.
- Search schedules.
- Notification preferences.
- Data export and deletion.
- Local storage and privacy settings.

## 15. API route outline

Use `/api/v1` as the API prefix.

```text
GET    /health

GET    /api/v1/profile
PUT    /api/v1/profile
GET    /api/v1/profile/skills
POST   /api/v1/profile/skills

POST   /api/v1/resumes/upload
GET    /api/v1/resumes
GET    /api/v1/resumes/{resume_id}
POST   /api/v1/resumes/{resume_id}/parse
POST   /api/v1/resumes/generate

POST   /api/v1/jobs/import
POST   /api/v1/jobs/search
GET    /api/v1/jobs
GET    /api/v1/jobs/{job_id}
POST   /api/v1/jobs/{job_id}/match
POST   /api/v1/jobs/{job_id}/save
POST   /api/v1/jobs/{job_id}/dismiss

POST   /api/v1/applications/prepare
GET    /api/v1/applications
POST   /api/v1/applications
GET    /api/v1/applications/{application_id}
PATCH  /api/v1/applications/{application_id}
POST   /api/v1/applications/{application_id}/events

GET    /api/v1/analytics/overview
GET    /api/v1/integrations
GET    /api/v1/settings
PUT    /api/v1/settings
```

Add pagination, filtering, validation, consistent error responses and OpenAPI documentation.

## 16. Security, privacy and reliability

- Keep the initial installation local-first.
- Bind local development services to localhost unless the user deliberately configures network access.
- Use environment variables and `.env` files excluded from Git.
- Provide `.env.example` with placeholder values only.
- Validate file type and size on upload; do not trust the filename extension alone.
- Store files outside the public web root and use generated opaque filenames.
- Avoid logging resumes, access tokens, passwords or sensitive screening answers.
- Use parameterized database access through SQLAlchemy.
- Add CSRF protection if cookie-based authentication is introduced.
- Add authentication before any network-accessible deployment.
- Use secure password hashing if local user authentication is implemented.
- Provide export and delete controls for candidate data.
- Add backups before enabling persistent production use.
- Include timeouts, retries with backoff and rate limits for integrations.
- Make scheduled tasks idempotent so the same search does not create duplicate jobs.

## 17. Testing requirements

### Unit tests

- Job normalization.
- URL canonicalization.
- Duplicate detection.
- Match scoring and hard eligibility checks.
- Resume parsing.
- AI response validation.
- Application state transitions.
- Screening-question safeguards.

### API tests

- Profile CRUD.
- Job import and search.
- Job details and match results.
- Resume upload and generation.
- Application creation and status updates.
- Analytics calculations.

### Frontend tests

- Navigation and page rendering.
- Profile editing.
- Job filters.
- Job save/dismiss actions.
- Application status updates.
- Resume review flow.

### Browser end-to-end tests

Use a local mock careers website created specifically for testing. Do not run automated tests against real job portals by default.

### Definition of done

- A clean install can start using the README instructions.
- Database migrations run successfully.
- User can enter a profile and upload a resume.
- User can manually import a job and see it in the jobs list.
- Duplicate imports are detected.
- Matching returns a score plus understandable reasons.
- Resume/cover-letter drafts use only approved facts.
- User can create and track an application.
- Application assistant stops before final submission.
- Tests pass and errors are handled gracefully.

## 18. Build phases and Cursor workflow

Build in small, verifiable stages. Do not ask Cursor to generate the entire application in one response.

### Phase 0 — inspect and plan

- Check the local environment and installed tools.
- Create the repository structure.
- Write architecture and implementation checklist.
- Confirm dependency versions before installation.
- Do not overwrite existing user files.

**Exit criteria:** repository structure, README outline, environment template and implementation plan exist.

### Phase 1 — project foundation

- Create FastAPI application and health endpoint.
- Create React + TypeScript + Vite frontend.
- Add PostgreSQL Docker Compose service.
- Configure SQLAlchemy and Alembic.
- Add linting, formatting and starter tests.

**Exit criteria:** frontend and backend both start; backend health endpoint works; database connection and first migration work.

### Phase 2 — profile and resume

- Build candidate profile CRUD.
- Build skills and experience editor.
- Add PDF/DOCX upload and parsing.
- Add approval controls for extracted facts and experience bullets.

**Exit criteria:** user can maintain a verified profile and review a parsed resume.

### Phase 3 — jobs workspace

- Build manual URL and pasted-description import.
- Normalize job records.
- Add duplicate detection and active/unknown/expired state.
- Build job list, detail page and filters.

**Exit criteria:** manually imported jobs display and duplicate handling works.

### Phase 4 — matching and AI

- Implement eligibility checks and deterministic score.
- Add AI job-description analyzer with typed output.
- Add strengths, gaps and match explanation.
- Support local AI configuration and graceful no-AI mode.

**Exit criteria:** a user can understand why a job matches and which requirements are unknown or missing.

### Phase 5 — application documents

- Generate tailored resume drafts from approved facts.
- Generate cover-letter drafts.
- Add document versioning and comparison.
- Export DOCX and PDF.

**Exit criteria:** generated documents are editable, traceable and fact-checked by the user.

### Phase 6 — application tracker

- Build application CRUD and status workflow.
- Add event timeline, notes and follow-up dates.
- Add dashboard and CSV export.

**Exit criteria:** user can track a complete application lifecycle.

### Phase 7 — source integrations

- Review official terms and permitted access for each target source.
- Add one integration at a time using the adapter interface.
- Add connector health/status and source attribution.
- Add rate limits, retries, logging and tests.

**Exit criteria:** every enabled connector has a documented permitted access method and does not bypass site protections.

### Phase 8 — application assistance

- Build browser launch and user-controlled session handling.
- Support only approved, tested form patterns.
- Map form fields to confirmed profile data.
- Add review and confirmation screen.
- Test only against a local mock application form first.

**Exit criteria:** assistant can prepare supported forms and reliably stop before final submission.

### Phase 9 — polish and release

- Improve visual design, accessibility and responsive behavior.
- Add logs, error reporting and backup/export guidance.
- Review security and privacy.
- Complete setup documentation and release checklist.

**Exit criteria:** a fresh local setup works end-to-end using the documented instructions.

## 19. Local development commands

Cursor should tailor exact commands to the detected environment and generated files. A likely workflow is:

```bash
# Start database
 docker compose up -d db

# Backend virtual environment (macOS/Linux)
 python3 -m venv .venv
 source .venv/bin/activate
 pip install -r backend/requirements.txt

# Run backend
 uvicorn app.main:app --reload --app-dir backend

# Frontend (in a second terminal)
 cd frontend
 npm install
 npm run dev
```

The README must provide separate Windows PowerShell instructions as well. Do not assume a command succeeded; report actual output and troubleshoot failures.

## 20. Environment variables

Create `.env.example` with safe placeholders:

```dotenv
APP_ENV=development
APP_HOST=127.0.0.1
APP_PORT=8000

DATABASE_URL=postgresql+psycopg://applypilot:change-me@localhost:5432/applypilot

AI_PROVIDER=none
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=
OPENAI_API_KEY=
OPENAI_MODEL=

STORAGE_DIR=./storage
MAX_UPLOAD_MB=15
LOG_LEVEL=INFO
```

Do not commit a real `.env` file. Use a strong locally generated database password. If a hosted AI key is not configured, the app must still run without AI functionality.

## 21. Master prompt to give Cursor

Copy the following prompt into Cursor Agent mode after adding this file to the project root as `PROJECT_PLAN.md`:

```text
You are the senior full-stack engineer responsible for implementing ApplyPilot AI.

First read PROJECT_PLAN.md completely. Treat it as the product requirements document and source of truth.

I want you to build this project in small, testable phases. Do not attempt to generate the entire application in one pass.

IMPORTANT WORKING RULES:
1. Inspect the existing repository and local environment before changing files.
2. Do not overwrite or delete existing user work without asking.
3. Start by producing a concise implementation plan, listing the files you intend to create or modify, the dependencies required, and any assumptions.
4. Implement only Phase 1 from the plan initially. Do not jump ahead to job scraping, AI generation or browser automation.
5. Use clean, modular, typed and maintainable code. Add comments only where they clarify non-obvious logic.
6. Use FastAPI, Python, React, TypeScript, Vite, PostgreSQL, SQLAlchemy and Alembic as specified in PROJECT_PLAN.md.
7. Keep frontend and backend separated. Use environment variables for configuration. Never hard-code API keys or passwords.
8. Add tests with each feature. Run the tests and relevant build commands after implementation.
9. Do not claim a command or test passed unless you actually ran it and saw the result.
10. If a dependency, command or environment assumption fails, explain the error and fix it before proceeding.
11. Do not invent job-board APIs, credentials or platform permissions. Any future connector must use an official or otherwise permitted access method documented in the project.
12. Never bypass CAPTCHAs, MFA, rate limits, anti-bot protections or platform restrictions. The application must require user review before final application submission.
13. Keep the application functional when no AI API key is configured.
14. Follow the database schema, API outline, security requirements and definition of done in PROJECT_PLAN.md. You may suggest improvements, but explain them before making a material architecture change.

FIRST TASK:
- Inspect the repository and environment.
- Summarize what is already present.
- Propose the Phase 1 file changes.
- Then implement the Phase 1 foundation only: FastAPI health endpoint, React/Vite frontend shell, PostgreSQL Docker Compose service, SQLAlchemy connection setup, Alembic initial migration setup, configuration files, README setup instructions and starter tests.
- Run the backend tests and frontend build, and report exact results.
- Stop after Phase 1 and give me the commands to run the application locally.
```

## 22. How to work with Cursor after Phase 1

At the end of each phase, ask Cursor to:

1. Summarize what it changed.
2. List every new and modified file.
3. Run relevant tests and builds.
4. Report failures honestly and fix them before moving on.
5. Update a `IMPLEMENTATION_STATUS.md` checklist in the repository.
6. Explain how to run and manually verify the feature.

Then give Cursor this next-step prompt:

```text
Read PROJECT_PLAN.md and IMPLEMENTATION_STATUS.md. Identify the next incomplete phase only. Before coding, tell me the planned changes and acceptance criteria. Implement that phase, add tests, run the tests/build, update IMPLEMENTATION_STATUS.md and stop. Do not implement later phases early.
```

## 23. Release checklist

Before considering the MVP complete, verify:

- [ ] Fresh clone can be configured using README instructions.
- [ ] No secrets are committed.
- [ ] Database migrations work from an empty database.
- [ ] Candidate profile can be created, edited and deleted/exported.
- [ ] Resume uploads are validated and stored privately.
- [ ] Jobs can be manually imported and deduplicated.
- [ ] Matching results show explainable strengths, gaps and unknowns.
- [ ] AI is optional and structured output is validated.
- [ ] Generated resumes and letters use approved facts only.
- [ ] Application tracking and event history work.
- [ ] Browser assistance uses permitted workflows and a human review checkpoint.
- [ ] Tests pass and README documents known limitations.

---

## Final implementation priority

**Build order:** Foundation → Candidate profile → Resume parser → Manual job import → Job matching → Resume/cover-letter generation → Application tracker → Source integrations → Browser-assisted form filling.

Do not start by trying to make Indeed, Naukri, LinkedIn and Cisco all auto-apply. First make the core application reliable with manual imports and a complete tracking workflow. Then integrate each source safely and independently.
