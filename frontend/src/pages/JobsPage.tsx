import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  fetchIntegrations,
  fetchJobs,
  fetchProfile,
  importJob,
  searchRemoteJobs,
  updateJobState,
} from '../lib/api'
import type { Job } from '../types/jobs'

export function JobsPage() {
  const queryClient = useQueryClient()
  const [q, setQ] = useState('')
  const [location, setLocation] = useState('')
  const [roleSlug, setRoleSlug] = useState('')
  const [source, setSource] = useState('')
  const [workMode, setWorkMode] = useState('')
  const [lpaFit, setLpaFit] = useState('')
  const [importForm, setImportForm] = useState({
    url: '',
    job_title: '',
    company_name: '',
    location: 'India',
    description_text: '',
  })
  const [remotiveQuery, setRemotiveQuery] = useState('python developer')
  const [message, setMessage] = useState('')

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

  const jobsQuery = useQuery({
    queryKey: ['jobs', filters],
    queryFn: () => fetchJobs(filters),
  })
  const profileQuery = useQuery({ queryKey: ['profile'], queryFn: fetchProfile })
  const sourcesQuery = useQuery({ queryKey: ['integrations'], queryFn: fetchIntegrations })

  const importMutation = useMutation({
    mutationFn: () => importJob(importForm),
    onSuccess: async (job) => {
      setMessage(`Imported “${job.job_title}” → ${job.matched_role_name ?? 'unmatched'} · LPA ${job.lpa_fit_status ?? 'unknown'}`)
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
    },
    onError: (err: Error) => setMessage(err.message),
  })

  const searchMutation = useMutation({
    mutationFn: () => searchRemoteJobs({ query: remotiveQuery, limit: 20 }),
    onSuccess: async (result) => {
      setMessage(`Remotive: ${result.created} new, ${result.updated} updated`)
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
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

  return (
    <section className="space-y-8">
      <div>
        <h1 className="text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
          Jobs
        </h1>
        <p className="mt-2 max-w-3xl text-[var(--ink-muted)]">
          Pull permitted public feeds (Remotive), or paste Naukri / LinkedIn / Indeed /
          company career URLs. Each job is matched to a role track, resume, location prefs,
          and target LPA.
        </p>
      </div>

      {message && (
        <p className="rounded-lg bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent)]">
          {message}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3 rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
          <h2 className="text-lg font-semibold">Manual import (any site)</h2>
          <p className="text-sm text-[var(--ink-muted)]">
            Paste a job link + description from Naukri, LinkedIn, Indeed, Cisco careers, etc.
          </p>
          <input
            className="input"
            placeholder="Job URL"
            value={importForm.url}
            onChange={(e) => setImportForm({ ...importForm, url: e.target.value })}
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              className="input"
              placeholder="Title"
              value={importForm.job_title}
              onChange={(e) => setImportForm({ ...importForm, job_title: e.target.value })}
            />
            <input
              className="input"
              placeholder="Company"
              value={importForm.company_name}
              onChange={(e) => setImportForm({ ...importForm, company_name: e.target.value })}
            />
          </div>
          <input
            className="input"
            placeholder="Location (India, Remote, UAE…)"
            value={importForm.location}
            onChange={(e) => setImportForm({ ...importForm, location: e.target.value })}
          />
          <textarea
            className="input min-h-28"
            placeholder="Paste full JD including LPA if listed (e.g. 8-12 LPA)"
            value={importForm.description_text}
            onChange={(e) =>
              setImportForm({ ...importForm, description_text: e.target.value })
            }
          />
          <button
            type="button"
            className="btn-primary"
            disabled={importMutation.isPending}
            onClick={() => importMutation.mutate()}
          >
            Import & match
          </button>
        </div>

        <div className="space-y-3 rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
          <h2 className="text-lg font-semibold">Search Remotive (public API)</h2>
          <p className="text-sm text-[var(--ink-muted)]">
            Official remote-jobs API — good for Remote / worldwide. India portals stay on
            Manual import until an official API is configured.
          </p>
          <input
            className="input"
            value={remotiveQuery}
            onChange={(e) => setRemotiveQuery(e.target.value)}
            placeholder="e.g. business analyst, python"
          />
          <button
            type="button"
            className="btn-primary"
            disabled={searchMutation.isPending}
            onClick={() => searchMutation.mutate()}
          >
            {searchMutation.isPending ? 'Searching…' : 'Run Remotive search'}
          </button>

          <div className="border-t border-[var(--line)] pt-3">
            <h3 className="text-sm font-semibold">Source status</h3>
            <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-xs text-[var(--ink-muted)]">
              {(sourcesQuery.data ?? []).map((src) => (
                <li key={src.id}>
                  <span className="font-medium text-[var(--ink)]">{src.display_name}</span>
                  {' — '}
                  {src.status}
                  {src.base_url ? ` · ${src.base_url}` : ''}
                </li>
              ))}
            </ul>
            <Link to="/settings" className="mt-2 inline-block text-sm text-[var(--accent)]">
              Full source / location guide →
            </Link>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 rounded-[var(--radius)] border border-[var(--line)] bg-white p-4">
        <input className="input max-w-xs" placeholder="Search title/company" value={q} onChange={(e) => setQ(e.target.value)} />
        <input className="input max-w-[10rem]" placeholder="Location" value={location} onChange={(e) => setLocation(e.target.value)} />
        <select className="input max-w-[12rem]" value={roleSlug} onChange={(e) => setRoleSlug(e.target.value)}>
          <option value="">All role tracks</option>
          {(profileQuery.data?.role_profiles ?? []).map((role) => (
            <option key={role.id} value={role.slug}>
              {role.name}
            </option>
          ))}
        </select>
        <select className="input max-w-[10rem]" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">All sources</option>
          <option value="manual_import">Manual</option>
          <option value="remotive">Remotive</option>
        </select>
        <select className="input max-w-[9rem]" value={workMode} onChange={(e) => setWorkMode(e.target.value)}>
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
          />
        ))}
        {!jobsQuery.isLoading && !(jobsQuery.data ?? []).length && (
          <p className="text-sm text-[var(--ink-muted)]">
            No jobs yet. Import a JD or run a Remotive search.
          </p>
        )}
      </div>
    </section>
  )
}

function JobCard({
  job,
  onState,
}: {
  job: Job
  onState: (action: 'save' | 'dismiss' | 'interested') => void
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
          LPA JD: {job.lpa_min ?? '—'}–{job.lpa_max ?? '—'} ({job.lpa_fit_status ?? 'unknown'})
        </Pill>
        <Pill>State: {job.user_state}</Pill>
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
        <button type="button" className="btn-secondary" onClick={() => onState('interested')}>
          Interested
        </button>
        <button type="button" className="btn-secondary" onClick={() => onState('save')}>
          Save
        </button>
        <button type="button" className="btn-secondary" onClick={() => onState('dismiss')}>
          Dismiss
        </button>
        <Link to={`/jobs/${job.id}`} className="btn-primary">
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
