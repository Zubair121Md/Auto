import type { Job, JobSearchResult, SourceIntegration } from '../types/jobs'
import type { LpaCheckResult, Profile, Resume, RoleProfile } from '../types/profile'

export type HealthResponse = {
  status: string
  app_env: string
  database: string
  ai_provider: string
  require_user_approval_before_submit: boolean
}

/** Render API origin in production, empty in local (Vite proxy). */
const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, '') || ''

function apiUrl(path: string): string {
  return `${API_BASE}${path}`
}

async function json<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const text = await response.text()
    throw new Error(text || `Request failed (${response.status})`)
  }
  return response.json()
}

/** One shared wake lock so parallel Dashboard calls don't each cold-start Render. */
let wakePromise: Promise<void> | null = null

async function ensureApiAwake(): Promise<void> {
  if (!API_BASE) return
  if (!wakePromise) {
    wakePromise = (async () => {
      // Free Render can take 60–90s to wake; browsers report that as a "CORS" error.
      for (let i = 0; i < 4; i++) {
        const ctrl = new AbortController()
        const timer = setTimeout(() => ctrl.abort(), 90_000)
        try {
          const res = await fetch(apiUrl('/health'), { signal: ctrl.signal })
          clearTimeout(timer)
          if (res.ok) return
        } catch {
          clearTimeout(timer)
        }
        await new Promise((r) => setTimeout(r, 2000 * (i + 1)))
      }
    })().finally(() => {
      // Allow a later re-wake if the service sleeps again.
      setTimeout(() => {
        wakePromise = null
      }, 5 * 60_000)
    })
  }
  await wakePromise
}

/** Render free tier can sleep — wake once, then retry so the UI recovers. */
async function apiFetch(path: string, init?: RequestInit, retries = 3): Promise<Response> {
  await ensureApiAwake()
  let lastError: unknown
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 90_000)
    try {
      const response = await fetch(apiUrl(path), {
        ...init,
        signal: controller.signal,
      })
      clearTimeout(timer)
      return response
    } catch (err) {
      clearTimeout(timer)
      lastError = err
      // Drop wake cache and try again (service may still be coming up).
      wakePromise = null
      if (attempt < retries) {
        await ensureApiAwake()
        await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)))
      }
    }
  }
  const message =
    lastError instanceof Error && lastError.name === 'AbortError'
      ? 'API timed out — Render is waking from sleep (~60–90s). Wait and refresh.'
      : `API unreachable (${lastError instanceof Error ? lastError.message : 'network error'}). Free Render sleeps when idle — wait ~90s and retry. Browser may show this as a CORS error while the server is down.`
  throw new Error(message)
}

export async function fetchHealth(): Promise<HealthResponse> {
  return json(await apiFetch('/health'))
}

export async function fetchProfile(): Promise<Profile> {
  return json(await apiFetch('/api/v1/profile'))
}

export async function saveProfile(
  payload: Omit<Profile, 'id' | 'role_profiles' | 'created_at' | 'updated_at'>,
): Promise<Profile> {
  return json(
    await apiFetch('/api/v1/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  )
}

export async function saveRoleProfile(
  role: Partial<RoleProfile> & { name: string; slug: string },
): Promise<RoleProfile> {
  const { id, ...body } = role
  const url = id ? `/api/v1/profile/roles/${id}` : '/api/v1/profile/roles'
  return json(
    await apiFetch(url, {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
}

export async function fetchResumes(): Promise<Resume[]> {
  return json(await apiFetch('/api/v1/resumes'))
}

export async function uploadResume(input: {
  file: File
  label: string
  role_slug?: string
  is_master?: boolean
  link_to_role?: boolean
}): Promise<Resume> {
  const form = new FormData()
  form.append('file', input.file)
  form.append('label', input.label)
  if (input.role_slug) form.append('role_slug', input.role_slug)
  form.append('is_master', String(Boolean(input.is_master)))
  form.append('link_to_role', String(input.link_to_role ?? true))
  return json(await apiFetch('/api/v1/resumes/upload', { method: 'POST', body: form }))
}

export async function checkLpa(
  roleProfileId: string,
  jobDescription: string,
): Promise<LpaCheckResult> {
  return json(
    await apiFetch('/api/v1/profile/lpa-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role_profile_id: roleProfileId,
        job_description: jobDescription,
      }),
    }),
  )
}

export async function fetchIntegrations(): Promise<SourceIntegration[]> {
  return json(await apiFetch('/api/v1/integrations'))
}

export async function fetchJobs(
  params: Record<string, string | number | boolean | undefined> = {},
): Promise<Job[]> {
  const qs = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === '') return
    if (value === false) return
    qs.set(key, String(value))
  })
  const suffix = qs.toString() ? `?${qs}` : ''
  return json(await apiFetch(`/api/v1/jobs${suffix}`))
}

export async function fetchJob(id: string): Promise<Job> {
  return json(await apiFetch(`/api/v1/jobs/${id}`))
}

export async function importJob(payload: {
  url?: string
  job_title?: string
  company_name?: string
  location?: string
  description_text?: string
}): Promise<Job> {
  return json(
    await apiFetch('/api/v1/jobs/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  )
}

export async function searchRemoteJobs(payload: {
  source?: string
  query?: string
  limit?: number
  sources?: string
}): Promise<JobSearchResult> {
  return json(
    await apiFetch('/api/v1/jobs/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: payload.source ?? 'all',
        query: payload.query ?? '',
        limit: payload.limit ?? 20,
        sources: payload.sources ?? '',
      }),
    }),
  )
}

export async function discoverJobs(payload: {
  query?: string
  limit?: number
  sources?: string
} = {}): Promise<JobSearchResult> {
  return json(
    await apiFetch('/api/v1/jobs/discover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'all',
        query:
          payload.query ??
          'analyst OR business analyst OR data analyst OR python OR developer OR software OR intern OR graduate OR junior',
        limit: payload.limit ?? 100,
        sources: payload.sources ?? '',
      }),
    }),
  )
}

export async function queueIndiaVerifies(limit = 100): Promise<unknown> {
  return json(
    await apiFetch(`/api/v1/agent/tasks/verify-batch?limit=${limit}`, {
      method: 'POST',
    }),
  )
}

export async function fetchJobStats(): Promise<{
  jobs_total: number
  strong_matches: number
  interested: number
  saved: number
  applied?: number
  openable_listings?: number
  pending_verify?: number
  verified_any?: number
}> {
  return json(await apiFetch('/api/v1/jobs/stats'))
}

export async function updateJobState(
  id: string,
  action: 'save' | 'dismiss' | 'interested' | 'match' | 'applied',
): Promise<Job> {
  return json(await apiFetch(`/api/v1/jobs/${id}/${action}`, { method: 'POST' }))
}

export async function markJobApplied(id: string, applied = true): Promise<Job> {
  const q = applied ? '' : '?applied=false'
  return json(await apiFetch(`/api/v1/jobs/${id}/applied${q}`, { method: 'POST' }))
}

export type AppSettings = {
  app_env: string
  ai_provider: string
  application_mode: string
  require_user_approval_before_submit: boolean
  source_request_gap_seconds: number
  supabase_configured: boolean
  adzuna_configured?: boolean
  database_host_hint: string
  scheduler: {
    enabled: boolean
    interval_minutes: number
    request_gap_seconds: number
    sources?: string
    application_mode?: string
    running: boolean
    jobs: { id: string; next_run_time: string | null }[]
    last_run: { status: string; finished_at: string; detail: string }
    note?: string
  }
  policy: {
    human_approval_required: boolean
    no_captcha_bypass: boolean
    no_bot_evasion: boolean
    no_linkedin_naukri_scrape?: boolean
    polite_pacing_only: boolean
    continuous_sources?: string
  }
}

export async function fetchSettings(): Promise<AppSettings> {
  return json(await apiFetch('/api/v1/settings'))
}

export async function updateScheduler(
  interval_minutes: number,
): Promise<AppSettings['scheduler']> {
  return json(
    await apiFetch('/api/v1/settings/scheduler', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ interval_minutes }),
    }),
  )
}

export type ApplicationEvent = {
  id: string
  event_type: string
  event_date: string
  description: string
  metadata_json: Record<string, unknown>
}

export type Application = {
  id: string
  job_id: string
  status: string
  applied_at: string | null
  resume_id: string | null
  notes: string
  next_follow_up_at: string | null
  prepared_payload_json: Record<string, unknown>
  user_edits_json: Record<string, unknown>
  external_confirmation_id: string | null
  events: ApplicationEvent[]
  created_at: string
  updated_at: string
}

export async function fetchApplications(): Promise<Application[]> {
  return json(await apiFetch('/api/v1/applications'))
}

export async function prepareApplication(
  jobId: string,
  notes = '',
): Promise<Application> {
  return json(
    await apiFetch('/api/v1/applications/prepare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ job_id: jobId, notes }),
    }),
  )
}

export async function prepareManualEntry(
  jobId: string,
  notes = '',
): Promise<Application> {
  return json(
    await apiFetch('/api/v1/applications/prepare-manual', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ job_id: jobId, notes }),
    }),
  )
}

export async function markManualEntry(applicationId: string): Promise<Application> {
  return json(
    await apiFetch(`/api/v1/applications/${applicationId}/manual-entry`, {
      method: 'POST',
    }),
  )
}

export async function approveApplication(id: string): Promise<Application> {
  return json(await apiFetch(`/api/v1/applications/${id}/approve`, { method: 'POST' }))
}

export async function markApplicationSubmitted(id: string): Promise<Application> {
  return json(
    await apiFetch(`/api/v1/applications/${id}/mark-submitted`, { method: 'POST' }),
  )
}

export async function updateApplication(
  id: string,
  payload: {
    status?: string
    notes?: string
    user_edits?: Record<string, unknown>
    external_confirmation_id?: string
  },
): Promise<Application> {
  return json(
    await apiFetch(`/api/v1/applications/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  )
}

export type EmployerStats = {
  total: number
  enabled: number
  by_ats: Record<string, number>
  last_ok: number
  last_error: number
}

export type EmployerBoard = {
  id: string
  company_name: string
  ats_type: string
  board_token: string
  career_url: string | null
  region_hint: string
  enabled: boolean
  last_crawled_at: string | null
  last_status: string
  last_error: string
  jobs_found_last_run: number
  crawl_priority: number
}

export async function fetchEmployerStats(): Promise<EmployerStats> {
  return json(await apiFetch('/api/v1/employers/stats'))
}

export async function syncEmployers(): Promise<Record<string, number>> {
  return json(await apiFetch('/api/v1/employers/sync', { method: 'POST' }))
}

export async function fetchEmployers(params: {
  ats_type?: string
  region?: string
  limit?: number
} = {}): Promise<EmployerBoard[]> {
  const qs = new URLSearchParams()
  if (params.ats_type) qs.set('ats_type', params.ats_type)
  if (params.region) qs.set('region', params.region)
  qs.set('limit', String(params.limit ?? 50))
  return json(await apiFetch(`/api/v1/employers?${qs}`))
}

export async function crawlEmployers(payload: {
  batch_size?: number
  query?: string
  region?: string
  ats_type?: string
  continuous?: boolean
  max_boards?: number
} = {}): Promise<{
  boards_crawled: number
  created: number
  updated: number
  errors: string[]
  message: string
  verify_tasks_queued?: number
  batches?: number
  continuous?: boolean
}> {
  return json(
    await apiFetch('/api/v1/employers/crawl', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        batch_size: payload.batch_size ?? 200,
        query: payload.query ?? '',
        region: payload.region ?? '',
        ats_type: payload.ats_type ?? '',
        continuous: payload.continuous ?? true,
        max_boards: payload.max_boards ?? 400,
      }),
    }),
  )
}

/** Discover + crawl + verify toward ~150 Open jobs. */
export async function refillOpenPipeline(): Promise<{
  discover: JobSearchResult
  crawl?: Awaited<ReturnType<typeof crawlEmployers>>
  verify?: unknown
}> {
  const discover = await discoverJobs({ limit: 100 })
  let crawl: Awaited<ReturnType<typeof crawlEmployers>> | undefined
  try {
    crawl = await crawlEmployers({ continuous: true, max_boards: 120, batch_size: 40 })
  } catch {
    crawl = undefined
  }
  let verify: unknown
  try {
    verify = await queueIndiaVerifies(120)
  } catch {
    verify = undefined
  }
  return { discover, crawl, verify }
}

export async function fetchPortalQueue(): Promise<Job[]> {
  return json(await apiFetch('/api/v1/portal/queue'))
}

export async function fetchPortalListings(status = 'published'): Promise<Job[]> {
  return json(await apiFetch(`/api/v1/portal/listings?status=${status}`))
}

export async function publishPortalListing(jobId: string): Promise<Job> {
  return json(
    await apiFetch(`/api/v1/portal/listings/${jobId}/publish`, { method: 'POST' }),
  )
}

export async function rejectPortalListing(jobId: string, reason = ''): Promise<Job> {
  return json(
    await apiFetch(`/api/v1/portal/listings/${jobId}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    }),
  )
}

export type AnswerMemory = {
  id: string
  question_raw: string
  answer: string
  source: string
  times_used: number
  updated_at: string
}

export type AgentTask = {
  id: string
  application_id: string
  task_type?: string
  status: string
  last_error: string
  payload_json?: Record<string, unknown>
  result_json?: Record<string, unknown>
  created_at: string
  updated_at?: string
}

export async function fetchAgentTasks(): Promise<AgentTask[]> {
  return json(await apiFetch('/api/v1/agent/tasks'))
}

export async function createAssistTask(applicationId: string): Promise<AgentTask> {
  return json(
    await apiFetch('/api/v1/agent/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ application_id: applicationId }),
    }),
  )
}

/** Ping local Mac worker so Chrome opens immediately (no poll wait). */
type DirectAssistJob = {
  id: string
  title?: string
  company?: string
  canonical_url: string
  location?: string
  description_text?: string
}

export async function wakeLocalAssist(task?: {
  id?: string
  application_id?: string
  job?: DirectAssistJob
}): Promise<{ ok: boolean; woken?: boolean; direct?: boolean; error?: string }> {
  try {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), 2500)
    const res = await fetch('http://127.0.0.1:8787/assist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        task_id: task?.id,
        application_id: task?.application_id,
        job: task?.job,
      }),
      signal: ctrl.signal,
    })
    clearTimeout(t)
    if (!res.ok) return { ok: false, error: `wake ${res.status}` }
    return (await res.json()) as { ok: boolean; woken?: boolean; direct?: boolean }
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Local worker not reachable on :8787 — start Local agent',
    }
  }
}

/** Queue assist on Render + wake Mac Chrome in one shot. */
/**
 * Help fill. With the job in hand, the Mac opens Chrome straight away from its cached
 * profile and the backend application is recorded in the background; otherwise
 * (or if the Mac can't take it directly) it falls back to a queued backend task.
 */
export async function startAssistApply(
  jobId: string,
  job?: Pick<Job, 'job_title' | 'company_name' | 'canonical_url' | 'location' | 'description_text'>,
): Promise<{
  task?: AgentTask
  woken: boolean
  wakeError?: string
}> {
  if (job?.canonical_url) {
    const direct = await wakeLocalAssist({
      job: {
        id: jobId,
        title: job.job_title,
        company: job.company_name,
        canonical_url: job.canonical_url,
        location: job.location ?? undefined,
        description_text: (job.description_text || '').slice(0, 1500),
      },
    })
    if (direct.ok && direct.direct) {
      void prepareApplication(jobId).catch(() => undefined)
      return { woken: true }
    }
  }
  const app = await prepareApplication(jobId)
  const task = await createAssistTask(app.id)
  const wake = await wakeLocalAssist({
    id: task.id,
    application_id: app.id,
  })
  return {
    task,
    woken: Boolean(wake.ok && wake.woken),
    wakeError: wake.ok ? undefined : wake.error,
  }
}

export async function fetchAnswerMemory(): Promise<AnswerMemory[]> {
  return json(await apiFetch('/api/v1/agent/answers'))
}

export async function saveAnswerMemory(question: string, answer: string): Promise<AnswerMemory> {
  return json(
    await apiFetch('/api/v1/agent/answers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, answer, source: 'manual' }),
    }),
  )
}

export async function suggestAnswer(
  question: string,
  jobContext = '',
): Promise<{
  answer: string
  confidence: number
  needs_manual: boolean
  sources: { source: string; title: string }[]
  matched_memory_id?: string | null
}> {
  return json(
    await apiFetch('/api/v1/agent/answers/suggest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, job_context: jobContext }),
    }),
  )
}

export type FmJobContext = {
  title?: string
  company?: string
  url?: string
  location?: string
  blurb?: string
}

export function setFmJobContext(ctx: FmJobContext | null) {
  try {
    if (!ctx) sessionStorage.removeItem('fm_job_context')
    else sessionStorage.setItem('fm_job_context', JSON.stringify(ctx))
    window.dispatchEvent(new CustomEvent('fm-job-context', { detail: ctx }))
  } catch {
    /* ignore */
  }
}

export function getFmJobContext(): FmJobContext | null {
  try {
    const raw = sessionStorage.getItem('fm_job_context')
    return raw ? (JSON.parse(raw) as FmJobContext) : null
  } catch {
    return null
  }
}

export function openFmAssist(question?: string) {
  window.dispatchEvent(
    new CustomEvent('fm-assist-open', { detail: { question: question || '' } }),
  )
}

export type AgentActivity = {
  id: string
  task_type: string
  status: string
  status_label: string
  action: string
  title: string
  company: string
  url: string
  open_form_url?: string
  filled?: unknown[]
  application_id: string
  worker_id: string | null
  detail: string
  result: Record<string, unknown>
  updated_at: string | null
  created_at: string | null
}

export type WorkerStatusSummary = {
  workers: {
    worker_id: string
    status: string
    platform: string
    last_seen_at: string | null
    meta: Record<string, unknown>
    fresh: boolean
  }[]
  any_online: boolean
  queued_tasks: number
  active_tasks: number
  current?: AgentActivity | null
  check_queue?: AgentActivity[]
  apply_queue?: AgentActivity[]
  recent_activity?: AgentActivity[]
}

export async function fetchWorkerStatus(): Promise<WorkerStatusSummary> {
  return json(await apiFetch('/api/v1/agent/workers/status'))
}

export async function queueVerifyBatch(limit = 40): Promise<AgentTask[]> {
  return json(
    await apiFetch(`/api/v1/agent/tasks/verify-batch?limit=${limit}`, { method: 'POST' }),
  )
}

export async function fetchPendingVerifyJobs(limit = 40): Promise<Job[]> {
  return json(await apiFetch(`/api/v1/jobs/pending-verify?limit=${limit}`))
}

export async function queuePilotFill(): Promise<AgentTask> {
  return json(await apiFetch('/api/v1/agent/tasks/pilot', { method: 'POST' }))
}

export async function deleteAgentTask(taskId: string): Promise<{ status: string; id: string }> {
  return json(await apiFetch(`/api/v1/agent/tasks/${taskId}`, { method: 'DELETE' }))
}

export async function reclaimStaleTasks(): Promise<{ reclaimed: number }> {
  return json(await apiFetch('/api/v1/agent/tasks/reclaim-stale', { method: 'POST' }))
}

export type ApplicationReview = {
  packet: {
    application_id: string
    status: string
    job: Record<string, unknown>
    candidate: Record<string, unknown>
    resume?: Record<string, unknown>
    knowledge_base?: {
      loaded?: boolean
      chunk_count?: number
      files?: string[]
    }
    saved_answers: { question: string; answer: string }[]
    policy?: Record<string, unknown>
  }
  field_preview: { label: string; value: unknown; source: string }[]
  experiences?: Record<string, unknown>[]
  saved_answers: { question: string; answer: string }[]
  policy?: Record<string, unknown>
}

export async function fetchApplicationReview(applicationId: string): Promise<ApplicationReview> {
  return json(await apiFetch(`/api/v1/agent/review/${applicationId}`))
}
