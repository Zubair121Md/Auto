import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  discoverJobs,
  fetchIntegrations,
  fetchJobs,
  fetchProfile,
  prepareApplication,
  updateJobState,
} from '../lib/api'
import type { Job } from '../types/jobs'

export function JobsPage() {
  const queryClient = useQueryClient()
  const [q, setQ] = useState('')
  const [location, setLocation] = useState('India')
  const [roleSlug, setRoleSlug] = useState('')
  const [source, setSource] = useState('')
  const [workMode, setWorkMode] = useState('')
  const [lpaFit, setLpaFit] = useState('')
  const [message, setMessage] = useState('')
  const [query, setQuery] = useState('analyst OR business analyst OR data analyst OR python')

  const filters = useMemo(
    () => ({
      q,
      location,
      role_slug: roleSlug,
      source,
      work_mode: workMode,
      lpa_fit: lpaFit,
    }),
    [q, location, roleSlug, source, workMode, lpaFit],
  )

  const jobsQuery = useQuery({ queryKey: ['jobs', filters], queryFn: () => fetchJobs(filters) })
  const profileQuery = useQuery({ queryKey: ['profile'], queryFn: fetchProfile })
  const sourcesQuery = useQuery({ queryKey: ['integrations'], queryFn: fetchIntegrations })

  const discoverMutation = useMutation({
    mutationFn: () => discoverJobs({ query, limit: 25 }),
    onSuccess: async (result) => {
      const parts = Object.entries(result.per_source || {})
        .map(([k, v]) => `${k} +${v.created}`)
        .join(' · ')
      const errs = (result as { errors?: string[] }).errors?.length
        ? ` · issues: ${(result as { errors?: string[] }).errors!.slice(0, 2).join('; ')}`
        : ''
      setMessage(`Discovery: +${result.created} new, ${result.updated} updated. ${parts}${errs}`)
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
      await queryClient.invalidateQueries({ queryKey: ['job-stats'] })
      await queryClient.invalidateQueries({ queryKey: ['integrations'] })
    },
    onError: (err: Error) => setMessage(err.message),
  })

  const stateMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'save' | 'dismiss' | 'interested' }) =>
      updateJobState(id, action),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
    },
  })

  const prepareMutation = useMutation({
    mutationFn: (id: string) => prepareApplication(id),
    onSuccess: async () => {
      setMessage('Application prepared — review it under Applications.')
      await queryClient.invalidateQueries({ queryKey: ['applications'] })
    },
    onError: (err: Error) => setMessage(err.message),
  })

  const continuous = (sourcesQuery.data ?? []).filter(
    (s) => (s.configuration_json as { continuous?: boolean })?.continuous || s.status === 'Available',
  )

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
          Jobs
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-[var(--ink-muted)]">
          India-first feed from Greenhouse, Lever, Remotive, Arbeitnow, and Adzuna. Matching is
          case-insensitive (analyst = Analyst) and scored against your role tracks + LPA.
        </p>
      </div>

      {message && (
        <p className="rounded-lg bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent)]">
          {message}
        </p>
      )}

      <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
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
        </div>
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
                    : 'bg-amber-50 text-[var(--warn)]',
              ].join(' ')}
            >
              {src.display_name}: {src.status}
            </span>
          ))}
        </div>
        <p className="mt-2 text-xs text-[var(--ink-muted)]">
          LinkedIn / Naukri continuous scrape is not available (terms &amp; bot protections) —
          Playwright cannot bypass that. Paste a listing URL via Manual import if needed. Adzuna
          needs <code>ADZUNA_APP_ID</code> + <code>ADZUNA_APP_KEY</code> on Render for India results.
        </p>
      </div>

      <div className="flex flex-wrap gap-3 rounded-[var(--radius)] border border-[var(--line)] bg-white p-4">
        <input
          className="input max-w-xs"
          placeholder="Search title/company"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <input
          className="input max-w-[10rem]"
          placeholder="Location (India)"
          value={location}
          onChange={(e) => setLocation(e.target.value)}
        />
        <button type="button" className="btn-secondary" onClick={() => setLocation('')}>
          Clear location
        </button>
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
      </div>

      <div className="space-y-3">
        {(jobsQuery.data ?? []).map((job) => (
          <JobCard
            key={job.id}
            job={job}
            onState={(action) => stateMutation.mutate({ id: job.id, action })}
            onPrepare={() => prepareMutation.mutate(job.id)}
            preparing={prepareMutation.isPending}
          />
        ))}
        {jobsQuery.isError && (
          <p className="text-sm text-[var(--warn)]">{(jobsQuery.error as Error).message}</p>
        )}
        {!jobsQuery.isLoading && !(jobsQuery.data ?? []).length && (
          <p className="text-sm text-[var(--ink-muted)]">
            No jobs for these filters — try clearing location, or run discovery.
          </p>
        )}
      </div>
    </section>
  )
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
  return (
    <article className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5 shadow-sm">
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
        <Pill>{job.user_state}</Pill>
        {job.canonical_url && job.canonical_url !== 'about:blank' && (
          <a
            href={job.canonical_url}
            target="_blank"
            rel="noreferrer"
            className="rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[var(--accent)]"
          >
            Original listing
          </a>
        )}
      </div>
      <p className="mt-3 line-clamp-2 text-sm text-[var(--ink-muted)]">
        {job.match_explanation || job.description_text.slice(0, 180)}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={preparing} onClick={onPrepare}>
          Prepare application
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
