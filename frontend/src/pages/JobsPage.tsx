import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  fetchJobs,
  markJobApplied,
  openFmAssist,
  prepareManualEntry,
  refillOpenPipeline,
  setFmJobContext,
  startAssistApply,
  updateJobState,
} from '../lib/api'
import { openExternalListing } from '../lib/urls'
import type { Job } from '../types/jobs'

function linkJobContext(job: Job) {
  setFmJobContext({
    title: job.job_title,
    company: job.company_name,
    url: job.canonical_url,
    location: job.location,
    blurb: (job.description_text || '').slice(0, 500),
  })
}

/** Open listing + FM assist — same path for “Open listing” and “I’ll apply myself”. */
function openListingWithFm(job: Job) {
  linkJobContext(job)
  openExternalListing(job.canonical_url, job.company_name)
  openFmAssist()
}

type ViewTab = 'open' | 'applied' | 'skipped'

export function JobsPage() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const tab: ViewTab =
    searchParams.get('tab') === 'applied'
      ? 'applied'
      : searchParams.get('tab') === 'skipped'
        ? 'skipped'
        : 'open'
  const [q, setQ] = useState('')
  const [message, setMessage] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  const filters = useMemo(() => {
    if (tab === 'applied') {
      return {
        q,
        cities: 'hyderabad,bangalore',
        user_state: 'applied',
        unapplied_only: false,
        india_only: 'true',
        verified_only: true,
      }
    }
    if (tab === 'skipped') {
      return {
        q,
        cities: 'hyderabad,bangalore',
        user_state: 'dismissed',
        unapplied_only: false,
        india_only: 'true',
        verified_only: true,
      }
    }
    return {
      q,
      cities: 'hyderabad,bangalore',
      unapplied_only: true,
      india_only: 'true',
      verified_only: true,
    }
  }, [q, tab])

  const jobsQuery = useQuery({ queryKey: ['jobs', filters], queryFn: () => fetchJobs(filters) })

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['jobs'] })
    await queryClient.invalidateQueries({ queryKey: ['job-stats'] })
    await queryClient.invalidateQueries({ queryKey: ['applications'] })
  }

  const discoverMutation = useMutation({
    mutationFn: () => refillOpenPipeline(),
    onSuccess: async (result) => {
      const d = result.discover
      const c = result.crawl
      setMessage(
        `Pipeline refill: +${d.created} discover · boards +${c?.created ?? 0} · ` +
          `verify queued · aiming ~150 Open (0–2 YOE Hyd/BLR)`,
      )
      await refresh()
    },
    onError: (err: Error) => setMessage(err.message),
  })

  const tickMutation = useMutation({
    mutationFn: ({ id, applied }: { id: string; applied: boolean }) => markJobApplied(id, applied),
    onMutate: async ({ id, applied }) => {
      await queryClient.cancelQueries({ queryKey: ['jobs'] })
      const prev = queryClient.getQueriesData({ queryKey: ['jobs'] })
      if (tab === 'open' && applied) {
        queryClient.setQueriesData({ queryKey: ['jobs'] }, (old: Job[] | undefined) =>
          Array.isArray(old) ? old.filter((j) => j.id !== id) : old,
        )
      }
      if (tab === 'applied' && !applied) {
        queryClient.setQueriesData({ queryKey: ['jobs'] }, (old: Job[] | undefined) =>
          Array.isArray(old) ? old.filter((j) => j.id !== id) : old,
        )
      }
      return { prev }
    },
    onError: (err: Error, _v, ctx) => {
      ctx?.prev?.forEach(([key, data]) => queryClient.setQueryData(key, data))
      setMessage(`Could not update tick: ${err.message}`)
    },
    onSuccess: async (_d, vars) => {
      setMessage(vars.applied ? 'Ticked — Applied. Refilling Open…' : 'Unticked — back to Open')
      await refresh()
      if (vars.applied) {
        // Top Open back toward ~150 in the background
        void import('../lib/api')
          .then(({ refillOpenPipeline }) => refillOpenPipeline())
          .then(() => refresh())
          .catch(() => undefined)
      }
    },
  })

  const dismissMutation = useMutation({
    mutationFn: (id: string) => updateJobState(id, 'dismiss'),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ['jobs'] })
      const prev = queryClient.getQueriesData({ queryKey: ['jobs'] })
      queryClient.setQueriesData({ queryKey: ['jobs'] }, (old: Job[] | undefined) =>
        Array.isArray(old) ? old.filter((j) => j.id !== id) : old,
      )
      return { prev }
    },
    onError: (err: Error, _id, ctx) => {
      ctx?.prev?.forEach(([key, data]) => queryClient.setQueryData(key, data))
      setMessage(`Dismiss failed: ${err.message}`)
    },
    onSuccess: async () => {
      setMessage('Skipped')
      await refresh()
    },
  })

  const assistMutation = useMutation({
    mutationFn: async (jobId: string) => {
      setBusyId(jobId)
      return startAssistApply(jobId)
    },
    onSuccess: async (res) => {
      setBusyId(null)
      setMessage(
        res.woken
          ? 'Chrome opening now — Submit there, then tick ✓ Applied once.'
          : `Task queued but Mac wake failed (${res.wakeError || 'worker offline'}). Open Local agent / restart worker, then Help fill again.`,
      )
      await refresh()
    },
    onError: (err: Error) => {
      setBusyId(null)
      setMessage(err.message)
    },
  })

  const manualMutation = useMutation({
    mutationFn: async (jobId: string) => {
      setBusyId(jobId)
      return prepareManualEntry(jobId)
    },
    onSuccess: async () => {
      setBusyId(null)
      setMessage('Open the listing, apply yourself, then tick ✓ Applied.')
      await refresh()
    },
    onError: (err: Error) => {
      setBusyId(null)
      setMessage(err.message)
    },
  })

  const jobs = jobsQuery.data ?? []
  const setTab = (next: ViewTab) => {
    if (next === 'open') setSearchParams({})
    else setSearchParams({ tab: next })
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-[var(--accent)]">
            Hyderabad + Bangalore
          </p>
          <h1 className="mt-1 text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
            Jobs
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-[var(--ink-muted)]">
            0–2 years experience only (Hyd + Bangalore). Tick ✓ when you apply. Help fill on Mac or
            apply yourself — everything stays here.
          </p>
        </div>
        <button
          type="button"
          className="btn-primary"
          disabled={discoverMutation.isPending}
          onClick={() => discoverMutation.mutate()}
        >
          {discoverMutation.isPending ? 'Crawling…' : 'Find more jobs (~150)'}
        </button>
      </div>

      {message && (
        <p className="rounded-xl bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent)]">
          {message}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['open', 'Open'],
            ['applied', 'Applied ✓'],
            ['skipped', 'Skipped'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={tab === id ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setTab(id)}
          >
            {label}
            {tab === id ? ` (${jobs.length})` : ''}
          </button>
        ))}
      </div>

      <input
        className="input max-w-md"
        placeholder="Search title or company"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />

      <div className="space-y-2">
        {jobsQuery.isLoading && (
          <p className="text-sm text-[var(--ink-muted)]">Loading…</p>
        )}
        {jobsQuery.isError && (
          <p className="text-sm text-[var(--warn)]">{(jobsQuery.error as Error).message}</p>
        )}
        {!jobsQuery.isLoading && !jobs.length && (
          <p className="text-sm text-[var(--ink-muted)]">
            {tab === 'applied'
              ? 'No applied jobs yet — tick ✓ on a role after you apply.'
              : tab === 'skipped'
                ? 'Nothing skipped.'
                : 'No open jobs. Try Find more jobs, or Local agent → Queue posting checks.'}
          </p>
        )}
        {jobs.map((job) => (
          <JobRow
            key={job.id}
            job={job}
            applied={tab === 'applied' || job.user_state === 'applied'}
            busy={busyId === job.id}
            ticking={tickMutation.isPending && tickMutation.variables?.id === job.id}
            onTick={(applied) => tickMutation.mutate({ id: job.id, applied })}
            onDismiss={() => dismissMutation.mutate(job.id)}
            onAssist={() => {
              linkJobContext(job)
              assistMutation.mutate(job.id)
              openFmAssist()
            }}
            onManual={() => {
              // Same as Open listing: real URL + FM side panel (then mark for manual)
              openListingWithFm(job)
              manualMutation.mutate(job.id)
            }}
            onOpenListing={() => openListingWithFm(job)}
            showActions={tab === 'open'}
          />
        ))}
      </div>
    </section>
  )
}

function JobRow({
  job,
  applied,
  busy,
  ticking,
  onTick,
  onDismiss,
  onAssist,
  onManual,
  onOpenListing,
  showActions,
}: {
  job: Job
  applied: boolean
  busy: boolean
  ticking: boolean
  onTick: (applied: boolean) => void
  onDismiss: () => void
  onAssist: () => void
  onManual: () => void
  onOpenListing: () => void
  showActions: boolean
}) {
  return (
    <article className="panel flex gap-3 p-4">
      <label
        className={[
          'mt-0.5 flex h-10 w-10 shrink-0 cursor-pointer flex-col items-center justify-center rounded-xl border text-lg transition',
          applied
            ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
            : 'border-[var(--line)] bg-white text-[var(--ink-muted)] hover:border-[var(--accent)]',
        ].join(' ')}
        title={applied ? 'Applied — click to untick' : 'Tick when you have applied'}
      >
        <input
          type="checkbox"
          className="sr-only"
          checked={applied}
          disabled={ticking}
          onChange={(e) => onTick(e.target.checked)}
        />
        <span aria-hidden>{applied ? '✓' : '○'}</span>
      </label>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <Link to={`/jobs/${job.id}`} className="text-base font-semibold hover:underline">
              {job.job_title}
            </Link>
            <p className="text-sm text-[var(--ink-muted)]">
              {job.company_name} · {job.location}
              {job.match_score != null ? ` · ${job.match_score}/100` : ''}
            </p>
          </div>
          <button type="button" className="btn-secondary shrink-0" onClick={onOpenListing}>
            Open listing
          </button>
        </div>

        {showActions && (
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary"
              disabled={busy || ticking}
              onClick={onAssist}
            >
              {busy ? 'Starting…' : 'Help me fill'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy || ticking}
              onClick={onManual}
            >
              I’ll apply myself
            </button>
            <button type="button" className="btn-secondary" onClick={onOpenListing}>
              FM answers
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={ticking}
              onClick={() => onTick(true)}
            >
              Mark applied ✓
            </button>
            <button type="button" className="btn-secondary" onClick={onDismiss}>
              Skip
            </button>
          </div>
        )}

        {applied && (
          <p className="mt-2 text-xs font-medium text-[var(--accent)]">Applied ✓</p>
        )}
      </div>
    </article>
  )
}
