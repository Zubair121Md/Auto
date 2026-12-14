import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ExternalListingLink } from '../components/ExternalListingLink'
import {
  createAssistTask,
  fetchJob,
  markJobApplied,
  openFmAssist,
  prepareApplication,
  prepareManualEntry,
  setFmJobContext,
  updateJobState,
} from '../lib/api'

export function JobDetailPage() {
  const { jobId } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const jobQuery = useQuery({
    queryKey: ['job', jobId],
    queryFn: () => fetchJob(jobId!),
    enabled: Boolean(jobId),
  })

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['job', jobId] })
    await queryClient.invalidateQueries({ queryKey: ['jobs'] })
    await queryClient.invalidateQueries({ queryKey: ['job-stats'] })
  }

  const tickMutation = useMutation({
    mutationFn: (applied: boolean) => markJobApplied(jobId!, applied),
    onSuccess: async (_d, applied) => {
      await refresh()
      if (applied) navigate('/jobs?tab=applied')
    },
  })

  const dismissMutation = useMutation({
    mutationFn: () => updateJobState(jobId!, 'dismiss'),
    onSuccess: async () => {
      await refresh()
      navigate('/jobs')
    },
  })

  const assistMutation = useMutation({
    mutationFn: async () => {
      const app = await prepareApplication(jobId!)
      return createAssistTask(app.id)
    },
    onSuccess: refresh,
  })

  const manualMutation = useMutation({
    mutationFn: () => prepareManualEntry(jobId!),
    onSuccess: refresh,
  })

  if (jobQuery.isLoading) return <p>Loading…</p>
  if (jobQuery.isError || !jobQuery.data) {
    return (
      <p className="text-[var(--warn)]">
        Job not found. <Link to="/jobs">Back to jobs</Link>
      </p>
    )
  }

  const job = jobQuery.data
  const applied = job.user_state === 'applied'
  const linkFm = () => {
    setFmJobContext({
      title: job.job_title,
      company: job.company_name,
      url: job.canonical_url,
      location: job.location,
      blurb: (job.description_text || '').slice(0, 500),
    })
    openFmAssist()
  }

  return (
    <section className="space-y-6">
      <Link to="/jobs" className="text-sm text-[var(--accent)]">
        ← Jobs
      </Link>
      <div className="flex flex-wrap items-start gap-4">
        <button
          type="button"
          className={[
            'flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border text-xl',
            applied
              ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
              : 'border-[var(--line)] bg-white text-[var(--ink-muted)]',
          ].join(' ')}
          disabled={tickMutation.isPending}
          onClick={() => tickMutation.mutate(!applied)}
          title={applied ? 'Untick applied' : 'Tick when applied'}
        >
          {applied ? '✓' : '○'}
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
            {job.job_title}
          </h1>
          <p className="mt-2 text-[var(--ink-muted)]">
            {job.company_name} · {job.location} · {job.work_mode}
          </p>
          {applied && (
            <p className="mt-1 text-sm font-semibold text-[var(--accent)]">Applied ✓</p>
          )}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Info label="Match" value={job.match_score != null ? `${job.match_score}/100` : '—'} />
        <Info label="Role" value={job.matched_role_name ?? '—'} />
        <Info
          label="LPA"
          value={`${job.lpa_min ?? '—'}–${job.lpa_max ?? '—'} · ${job.lpa_fit_status ?? '—'}`}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={assistMutation.isPending}
          onClick={() => assistMutation.mutate()}
        >
          {assistMutation.isPending ? 'Starting…' : 'Help me fill'}
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={manualMutation.isPending}
          onClick={() => {
            linkFm()
            manualMutation.mutate()
          }}
        >
          I’ll apply myself
        </button>
        <button type="button" className="btn-secondary" onClick={linkFm}>
          FM answers
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={tickMutation.isPending}
          onClick={() => tickMutation.mutate(true)}
        >
          Mark applied ✓
        </button>
        <button type="button" className="btn-secondary" onClick={() => dismissMutation.mutate()}>
          Skip
        </button>
        <ExternalListingLink
          href={job.canonical_url}
          className="btn-secondary"
          onClick={linkFm}
        >
          Open listing
        </ExternalListingLink>
      </div>

      <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
        <h2 className="font-semibold">Job description</h2>
        <pre className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-[var(--ink)]">
          {job.description_text || 'No description provided.'}
        </pre>
      </div>
    </section>
  )
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-4">
      <p className="text-xs uppercase tracking-wide text-[var(--ink-muted)]">{label}</p>
      <p className="mt-1 font-medium">{value}</p>
    </div>
  )
}
