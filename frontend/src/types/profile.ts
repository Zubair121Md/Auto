export type Skill = {
  id?: string
  name: string
  category: string
  proficiency: string
  years_used?: number | null
  last_used?: string | null
}

export type ExperienceBullet = {
  id?: string
  bullet_text: string
  evidence_note: string
  approved_for_resume: boolean
  metrics_user_confirmed: boolean
}

export type Experience = {
  id?: string
  organization: string
  job_title: string
  employment_type: string
  start_date?: string | null
  end_date?: string | null
  description: string
  verified: boolean
  bullets: ExperienceBullet[]
}

export type RoleProfile = {
  id: string
  name: string
  slug: string
  priority: number
  is_enabled: boolean
  target_lpa_min: number | null
  target_lpa_max: number | null
  accept_below_target: boolean
  locations_json: string[]
  work_modes_json: string[]
  employment_types_json: string[]
  experience_level: string
  required_skills_json: string[]
  preferred_skills_json: string[]
  must_have_keywords_json: string[]
  exclude_keywords_json: string[]
  notes: string
  resume_id: string | null
  created_at: string
  updated_at: string
}

export type Profile = {
  id: string
  full_name: string
  email: string
  phone?: string | null
  city?: string | null
  professional_summary: string
  education_json: unknown[]
  work_authorization_json: Record<string, unknown>
  preferences_json: Record<string, unknown>
  skills: Skill[]
  experiences: Experience[]
  role_profiles: RoleProfile[]
  created_at: string
  updated_at: string
}

export type Resume = {
  id: string
  file_name: string
  file_type: string
  label: string
  role_slug: string | null
  is_master_resume: boolean
  parsed_text: string
  created_at: string
}

export type LpaCheckResult = {
  status: string
  explanation: string
  jd_lpa_min: number | null
  jd_lpa_max: number | null
  jd_raw_match: string | null
  target_lpa_min: number | null
  target_lpa_max: number | null
  role_name: string
  resume_id: string | null
  resume_label: string | null
}
