import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ExternalListingLink } from '../components/ExternalListingLink'
import { fetchJob, prepareApplication, prepareManualEntry, updateJobState } from '../lib/api'

export function JobDetailPage() {
  const { jobId } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const jobQuery = useQuery({
    queryKey: ['job', jobId],
    queryFn: () => fetchJob(jobId!),
    enabled: Boolean(jobId),
  })

  const stateMutation = useMutation({
    mutationFn: (action: 'save' | 'dismiss' | 'interested' | 'match') =>
      updateJobState(jobId!, action),
    onSuccess: async (_data, action) => {
      await queryClient.invalidateQueries({ queryKey: ['job', jobId] })
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
      await queryClient.invalidateQueries({ queryKey: ['job-stats'] })
      if (action === 'dismiss') navigate('/jobs')
    },
  })

  const prepareMutation = useMutation({
    mutationFn: () => prepareApplication(jobId!),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['applications'] })
      navigate('/applications')
    },
  })

  const manualMutation = useMutation({
    mutationFn: () => prepareManualEntry(jobId!),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['applications'] })
      navigate('/applications?tab=manual')
    },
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

  return (
    <section className="space-y-6">
      <Link to="/jobs" className="text-sm text-[var(--accent)]">
        ← Jobs
      </Link>
      <div>
        <h1 className="text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
          {job.job_title}
        </h1>
        <p className="mt-2 text-[var(--ink-muted)]">
          {job.company_name} · {job.location} · {job.work_mode} · {job.employment_type}
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Info label="Match score" value={job.match_score != null ? `${job.match_score}/100` : '—'} />
        <Info label="Role track / resume" value={job.matched_role_name ?? '—'} />
        <Info
          label="LPA in JD vs you"
          value={`${job.lpa_min ?? '—'}–${job.lpa_max ?? '—'} · ${job.lpa_fit_status ?? 'unknown'}`}
        />
      </div>

      <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
        <h2 className="font-semibold">Why this match</h2>
        <p className="mt-2 text-sm text-[var(--ink-muted)]">{job.match_explanation}</p>
        <p className="mt-2 text-sm text-[var(--ink-muted)]">{job.lpa_fit_explanation}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={prepareMutation.isPending || manualMutation.isPending}
          onClick={() => prepareMutation.mutate()}
        >
          {prepareMutation.isPending ? 'Preparing…' : 'Prepare application'}
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={prepareMutation.isPending || manualMutation.isPending}
          onClick={() => manualMutation.mutate()}
        >
          {manualMutation.isPending ? 'Moving…' : 'Manual entry'}
        </button>
        <button type="button" className="btn-secondary" onClick={() => stateMutation.mutate('interested')}>
          Mark interested
        </button>
        <button type="button" className="btn-secondary" onClick={() => stateMutation.mutate('save')}>
          Save
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={stateMutation.isPending}
          onClick={() => stateMutation.mutate('dismiss')}
        >
          {stateMutation.isPending && stateMutation.variables === 'dismiss' ? 'Dismissing…' : 'Dismiss'}
        </button>
        <button type="button" className="btn-secondary" onClick={() => stateMutation.mutate('match')}>
          Re-run role match
        </button>
        <ExternalListingLink href={job.canonical_url} className="btn-secondary">
          Open listing
        </ExternalListingLink>
      </div>
      {prepareMutation.isError && (
        <p className="text-sm text-[var(--warn)]">{(prepareMutation.error as Error).message}</p>
      )}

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
