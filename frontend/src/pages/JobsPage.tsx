import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ExternalListingLink } from '../components/ExternalListingLink'
import {
  discoverJobs,
  fetchIntegrations,
  fetchJobs,
  fetchProfile,
  prepareApplication,
  updateJobState,
} from '../lib/api'
import type { Job } from '../types/jobs'

const INDIA_CITIES = [
  { key: 'hyderabad', label: 'Hyderabad' },
  { key: 'bangalore', label: 'Bangalore' },
  { key: 'chennai', label: 'Chennai' },
  { key: 'mumbai', label: 'Mumbai' },
  { key: 'pune', label: 'Pune' },
  { key: 'delhi_ncr', label: 'Delhi / NCR' },
  { key: 'kolkata', label: 'Kolkata' },
  { key: 'ahmedabad', label: 'Ahmedabad' },
  { key: 'remote_india', label: 'Remote (India)' },
]

const ALL_CITY_KEYS = INDIA_CITIES.map((c) => c.key)

export function JobsPage() {
  const queryClient = useQueryClient()
  const [searchParams] = useSearchParams()
  const viewAll = searchParams.get('view') === 'all'
  const minScoreParam = searchParams.get('min_score')
  const userStateParam = searchParams.get('user_state') || ''
  const openableParam = searchParams.get('openable') === '1'

  const [q, setQ] = useState('')
  // Empty cities = broad India/remote filter (matches dashboard Verified jobs count)
  const [cities, setCities] = useState<string[]>(viewAll ? [] : [])
  const [roleSlug, setRoleSlug] = useState('')
  const [source, setSource] = useState('')
  const [workMode, setWorkMode] = useState('')
  const [lpaFit, setLpaFit] = useState('')
  const [userState, setUserState] = useState(userStateParam)
  const [minScore, setMinScore] = useState(minScoreParam || '')
  const [openableOnly, setOpenableOnly] = useState(openableParam)
  const [message, setMessage] = useState('')
  const [query, setQuery] = useState('analyst OR business analyst OR data analyst OR python')

  useEffect(() => {
    if (viewAll) setCities([])
    if (userStateParam) setUserState(userStateParam)
    if (minScoreParam) setMinScore(minScoreParam)
    if (openableParam) setOpenableOnly(true)
  }, [viewAll, userStateParam, minScoreParam, openableParam])

  const filters = useMemo(
    () => ({
      q,
      // Omit cities when empty so API uses india_only (same gate as dashboard stats)
      cities: cities.length ? cities.join(',') : undefined,
      role_slug: roleSlug,
      source,
      work_mode: workMode,
      lpa_fit: lpaFit,
      user_state: userState || undefined,
      min_score: minScore || undefined,
      unapplied_only: true,
      openable_only: openableOnly || undefined,
      india_only: 'true',
      verified_only: true,
    }),
    [q, cities, roleSlug, source, workMode, lpaFit, userState, minScore, openableOnly],
  )

  const jobsQuery = useQuery({ queryKey: ['jobs', filters], queryFn: () => fetchJobs(filters) })
  const profileQuery = useQuery({ queryKey: ['profile'], queryFn: fetchProfile })
  const sourcesQuery = useQuery({ queryKey: ['integrations'], queryFn: fetchIntegrations })

  const discoverMutation = useMutation({
    mutationFn: () => discoverJobs({ query, limit: 50 }),
    onSuccess: async (result) => {
      const parts = Object.entries(result.per_source || {})
        .map(([k, v]) => `${k} +${v.created}`)
        .join(' · ')
      setMessage(`Discovery: +${result.created} new, ${result.updated} updated. ${parts}`)
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
      await queryClient.invalidateQueries({ queryKey: ['job-stats'] })
    },
    onError: (err: Error) => setMessage(err.message),
  })

  const stateMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'save' | 'dismiss' | 'interested' }) =>
      updateJobState(id, action),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
      await queryClient.invalidateQueries({ queryKey: ['job-stats'] })
    },
  })

  const [preparingId, setPreparingId] = useState<string | null>(null)
  const prepareMutation = useMutation({
    mutationFn: (id: string) => {
      setPreparingId(id)
      return prepareApplication(id)
    },
    onSuccess: async () => {
      setMessage('Application prepared — review it under Applications.')
      setPreparingId(null)
      await queryClient.invalidateQueries({ queryKey: ['applications'] })
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
    },
    onError: (err: Error) => {
      setPreparingId(null)
      setMessage(err.message)
    },
  })

  const toggleCity = (key: string) => {
    setCities((prev) => (prev.includes(key) ? prev.filter((c) => c !== key) : [...prev, key]))
  }

  const continuous = (sourcesQuery.data ?? []).filter(
    (s) => (s.configuration_json as { continuous?: boolean })?.continuous || s.status === 'Available',
  )
  const jobCount = jobsQuery.data?.length ?? 0

  return (
    <section className="space-y-6">
      <div>
        <p className="text-sm font-semibold text-[var(--accent)]">
          India · agent-verified active · unapplied
        </p>
        <h1 className="mt-1 text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
          Jobs
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-[var(--ink-muted)]">
          Only listings the Local agent confirmed still active appear here. Inactive ones are
          dropped. Submitted roles move to Applications. If this list is empty, open Local agent →
          Queue posting checks.
        </p>
      </div>

      {message && (
        <p className="rounded-xl bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent)]">
          {message}
        </p>
      )}

      <div className="panel p-5">
        <p className="mb-2 text-sm font-semibold">Cities</p>
        <div className="flex flex-wrap gap-2">
          {INDIA_CITIES.map((city) => {
            const on = cities.includes(city.key)
            return (
              <label key={city.key} className="city-chip" data-on={on ? 'true' : 'false'}>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => toggleCity(city.key)}
                />
                {city.label}
              </label>
            )
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setCities(['hyderabad', 'bangalore'])}
          >
            Hyd + Bangalore
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setCities(ALL_CITY_KEYS)}
          >
            Select all India
          </button>
        </div>
      </div>

      <div className="panel p-5">
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-[16rem] flex-1 text-sm">
            Discovery query
            <input className="input mt-1" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <button
            type="button"
            className="btn-primary"
            disabled={discoverMutation.isPending}
            onClick={() => discoverMutation.mutate()}
          >
            {discoverMutation.isPending ? 'Running…' : 'Discover across APIs'}
          </button>
          <Link to="/portal" className="btn-secondary">
            Crawl employer boards
          </Link>
        </div>
        <p className="mt-2 text-xs text-[var(--ink-muted)]">
          Chips below are capability flags — “Available” means the connector can run. Use Discover
          or Portal crawl to pull jobs. LinkedIn/Naukri stay unavailable by design.
        </p>
        <div className="mt-3 flex flex-wrap gap-2 text-xs text-[var(--ink-muted)]">
          {(sourcesQuery.data ?? []).map((src) => (
            <span
              key={src.id}
              title={src.reason}
              className={[
                'rounded-full px-2.5 py-1',
                src.status === 'Available'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : src.status === 'Unavailable'
                    ? 'bg-rose-50 text-rose-700'
                    : 'bg-[var(--saffron-soft)] text-[var(--warn)]',
              ].join(' ')}
            >
              {src.display_name}: {src.status}
            </span>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-3 panel p-4">
        <input
          className="input max-w-xs"
          placeholder="Search title/company"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          className="input max-w-[12rem]"
          value={roleSlug}
          onChange={(e) => setRoleSlug(e.target.value)}
        >
          <option value="">All role tracks</option>
          {(profileQuery.data?.role_profiles ?? []).map((role) => (
            <option key={role.id} value={role.slug}>
              {role.name}
            </option>
          ))}
        </select>
        <select className="input max-w-[10rem]" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">All sources</option>
          {continuous.map((s) => (
            <option key={s.source_name} value={s.source_name}>
              {s.display_name}
            </option>
          ))}
        </select>
        <select
          className="input max-w-[9rem]"
          value={workMode}
          onChange={(e) => setWorkMode(e.target.value)}
        >
          <option value="">Work mode</option>
          <option value="remote">Remote</option>
          <option value="hybrid">Hybrid</option>
          <option value="onsite">On-site</option>
        </select>
        <select className="input max-w-[10rem]" value={lpaFit} onChange={(e) => setLpaFit(e.target.value)}>
          <option value="">LPA fit</option>
          <option value="match">Match</option>
          <option value="below_target">Below target</option>
          <option value="missing_jd">Missing in JD</option>
        </select>
        <select
          className="input max-w-[10rem]"
          value={userState}
          onChange={(e) => setUserState(e.target.value)}
        >
          <option value="">Any state</option>
          <option value="interested">Interested</option>
          <option value="saved">Saved</option>
          <option value="new">New</option>
        </select>
        <select
          className="input max-w-[10rem]"
          value={minScore}
          onChange={(e) => setMinScore(e.target.value)}
        >
          <option value="">Any score</option>
          <option value="55">Strong (55+)</option>
          <option value="70">Very strong (70+)</option>
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={openableOnly}
            onChange={(e) => setOpenableOnly(e.target.checked)}
          />
          Openable URL only
        </label>
      </div>

      <p className="text-sm text-[var(--ink-muted)]">
        Showing <strong className="text-[var(--ink)]">{jobCount}</strong> agent-verified, unapplied
        India/remote jobs
        {cities.length
          ? ` filtered to ${cities.length} city chip(s)`
          : ' (same scope as dashboard Verified jobs)'}
        . Tick cities only if you want a tighter list.
      </p>

      <div className="space-y-3">
        {(jobsQuery.data ?? []).map((job) => (
          <JobCard
            key={job.id}
            job={job}
            onState={(action) => stateMutation.mutate({ id: job.id, action })}
            onPrepare={() => prepareMutation.mutate(job.id)}
            preparing={preparingId === job.id}
          />
        ))}
        {jobsQuery.isError && (
          <p className="text-sm text-[var(--warn)]">{(jobsQuery.error as Error).message}</p>
        )}
        {!jobsQuery.isLoading && !(jobsQuery.data ?? []).length && (
          <p className="text-sm text-[var(--ink-muted)]">
            No verified India/remote jobs yet. Dashboard “Pending agent check” means listings are
            waiting for Local agent → Queue posting checks. US-only verified roles are hidden from
            this India feed.
          </p>
        )}
      </div>
    </section>
  )
}

function formatPosted(job: Job): string | null {
  const raw = job.posted_at || job.first_seen_at
  if (!raw) return null
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return null
  const label = job.posted_at ? 'Posted' : 'First seen'
  return `${label} ${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`
}

function JobCard({
  job,
  onState,
  onPrepare,
  preparing,
}: {
  job: Job
  onState: (action: 'save' | 'dismiss' | 'interested') => void
  onPrepare: () => void
  preparing: boolean
}) {
  const posted = formatPosted(job)
  return (
    <article className="panel p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to={`/jobs/${job.id}`} className="text-lg font-semibold hover:underline">
            {job.job_title}
          </Link>
          <p className="text-sm text-[var(--ink-muted)]">
            {job.company_name} · {job.location} · {job.work_mode} · {job.source_name}
          </p>
        </div>
        <div className="text-right text-sm">
          <p className="font-semibold">{job.match_score != null ? `${job.match_score}/100` : '—'}</p>
          <p className="text-[var(--ink-muted)]">{job.matched_role_name ?? 'No role match'}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        <Pill>
          LPA: {job.lpa_min ?? '—'}–{job.lpa_max ?? '—'} ({job.lpa_fit_status ?? 'unknown'})
        </Pill>
        {posted && <Pill>{posted}</Pill>}
        <Pill>{job.user_state}</Pill>
        <ExternalListingLink
          href={job.canonical_url}
          className="rounded-full bg-[var(--accent-soft)] px-2.5 py-1 font-medium text-[var(--accent)]"
        />
      </div>
      <p className="mt-3 line-clamp-2 text-sm text-[var(--ink-muted)]">
        {job.match_explanation || job.description_text.slice(0, 180)}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={preparing} onClick={onPrepare}>
          {preparing ? 'Preparing…' : 'Prepare application'}
        </button>
        <button type="button" className="btn-secondary" onClick={() => onState('interested')}>
          Interested
        </button>
        <button type="button" className="btn-secondary" onClick={() => onState('save')}>
          Save
        </button>
        <button type="button" className="btn-secondary" onClick={() => onState('dismiss')}>
          Dismiss
        </button>
        <Link to={`/jobs/${job.id}`} className="btn-secondary">
          Details
        </Link>
      </div>
    </article>
  )
}

function Pill({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full bg-[var(--paper)] px-2.5 py-1 text-[var(--ink-muted)]">
      {children}
    </span>
  )
}
