export type Job = {
  id: string
  source_name: string
  source_job_id: string | null
  canonical_url: string
  company_name: string
  job_title: string
  location: string
  work_mode: string
  employment_type: string
  lpa_min: number | null
  lpa_max: number | null
  salary_currency: string | null
  salary_unit: string | null
  description_text: string
  status: string
  user_state: string
  matched_role_slug: string | null
  matched_role_name: string | null
  matched_resume_id: string | null
  lpa_fit_status: string | null
  lpa_fit_explanation: string | null
  match_score: number | null
  match_explanation: string | null
  first_seen_at: string
  posted_at?: string | null
  portal_status?: string
  extracted_json?: Record<string, unknown>
  qc_json?: Record<string, unknown>
  employer_board_id?: string | null
  published_at?: string | null
}

export type SourceIntegration = {
  id: string
  source_name: string
  display_name: string
  access_method: string
  status: string
  permission_review_status: string
  enabled: boolean
  base_url: string | null
  reason: string
  configuration_json: Record<string, unknown>
}

export type JobSearchResult = {
  created: number
  updated: number
  jobs: Job[]
  message?: string | null
  per_source?: Record<string, { created: number; updated: number; count: number }> | null
  errors?: string[] | null
}
