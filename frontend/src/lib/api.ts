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

export async function fetchHealth(): Promise<HealthResponse> {
  return json(await fetch(apiUrl('/health')))
}

export async function fetchProfile(): Promise<Profile> {
  return json(await fetch(apiUrl('/api/v1/profile')))
}

export async function saveProfile(
  payload: Omit<Profile, 'id' | 'role_profiles' | 'created_at' | 'updated_at'>,
): Promise<Profile> {
  return json(
    await fetch(apiUrl('/api/v1/profile'), {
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
    await fetch(apiUrl(url), {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
}

export async function fetchResumes(): Promise<Resume[]> {
  return json(await fetch(apiUrl('/api/v1/resumes')))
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
  return json(await fetch(apiUrl('/api/v1/resumes/upload'), { method: 'POST', body: form }))
}

export async function checkLpa(
  roleProfileId: string,
  jobDescription: string,
): Promise<LpaCheckResult> {
  return json(
    await fetch(apiUrl('/api/v1/profile/lpa-check'), {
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
  return json(await fetch(apiUrl('/api/v1/integrations')))
}

export async function fetchJobs(
  params: Record<string, string | number | undefined> = {},
): Promise<Job[]> {
  const qs = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== '') qs.set(key, String(value))
  })
  const suffix = qs.toString() ? `?${qs}` : ''
  return json(await fetch(apiUrl(`/api/v1/jobs${suffix}`)))
}

export async function fetchJob(id: string): Promise<Job> {
  return json(await fetch(apiUrl(`/api/v1/jobs/${id}`)))
}

export async function importJob(payload: {
  url?: string
  job_title?: string
  company_name?: string
  location?: string
  description_text?: string
}): Promise<Job> {
  return json(
    await fetch(apiUrl('/api/v1/jobs/import'), {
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
    await fetch(apiUrl('/api/v1/jobs/search'), {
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
    await fetch(apiUrl('/api/v1/jobs/discover'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'all',
        query: payload.query ?? 'python OR analyst OR developer OR business',
        limit: payload.limit ?? 20,
        sources: payload.sources ?? '',
      }),
    }),
  )
}

export async function fetchJobStats(): Promise<{
  jobs_total: number
  strong_matches: number
  interested: number
  saved: number
}> {
  return json(await fetch(apiUrl('/api/v1/jobs/stats')))
}

export async function updateJobState(
  id: string,
  action: 'save' | 'dismiss' | 'interested' | 'match',
): Promise<Job> {
  return json(await fetch(apiUrl(`/api/v1/jobs/${id}/${action}`), { method: 'POST' }))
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
  return json(await fetch(apiUrl('/api/v1/settings')))
}

export async function updateScheduler(
  interval_minutes: number,
): Promise<AppSettings['scheduler']> {
  return json(
    await fetch(apiUrl('/api/v1/settings/scheduler'), {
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
  return json(await fetch(apiUrl('/api/v1/applications')))
}

export async function prepareApplication(
  jobId: string,
  notes = '',
): Promise<Application> {
  return json(
    await fetch(apiUrl('/api/v1/applications/prepare'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ job_id: jobId, notes }),
    }),
  )
}

export async function approveApplication(id: string): Promise<Application> {
  return json(await fetch(apiUrl(`/api/v1/applications/${id}/approve`), { method: 'POST' }))
}

export async function markApplicationSubmitted(id: string): Promise<Application> {
  return json(
    await fetch(apiUrl(`/api/v1/applications/${id}/mark-submitted`), { method: 'POST' }),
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
    await fetch(apiUrl(`/api/v1/applications/${id}`), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  )
}
