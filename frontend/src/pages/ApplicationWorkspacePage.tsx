import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { ApplicationReviewPanel } from '../components/ApplicationReviewPanel'
import {
  approveApplication,
  createAssistTask,
  fetchApplicationReview,
  fetchApplications,
  markApplicationSubmitted,
} from '../lib/api'
import { ensureExternalUrl } from '../lib/urls'

export function ApplicationWorkspacePage() {
  const { applicationId = '' } = useParams()
  const queryClient = useQueryClient()

  const apps = useQuery({ queryKey: ['applications'], queryFn: fetchApplications })
  const review = useQuery({
    queryKey: ['application-review', applicationId],
    queryFn: () => fetchApplicationReview(applicationId),
    enabled: Boolean(applicationId),
  })

  const app = (apps.data ?? []).find((a) => a.id === applicationId)
  const payload = app?.prepared_payload_json || {}
  const job = (review.data?.packet?.job || {}) as Record<string, unknown>
  const formUrl = ensureExternalUrl(
    (typeof payload.open_form_url === 'string' && payload.open_form_url) ||
      (typeof job.canonical_url === 'string' && job.canonical_url) ||
      (typeof payload.canonical_url === 'string' && payload.canonical_url) ||
      null,
  )
  const agentResult =
    payload.agent_result && typeof payload.agent_result === 'object'
      ? (payload.agent_result as Record<string, unknown>)
      : {}
  const filled = Array.isArray(agentResult.filled) ? agentResult.filled.map(String) : []
  const manualAnswers = Array.isArray(agentResult.manualAnswers)
    ? (agentResult.manualAnswers as { question?: string; answer?: string }[])
    : []

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['applications'] })
    await queryClient.invalidateQueries({ queryKey: ['application-review', applicationId] })
    await queryClient.invalidateQueries({ queryKey: ['worker-status'] })
  }

  const approve = useMutation({
    mutationFn: () => approveApplication(applicationId),
    onSuccess: refresh,
  })
  const assist = useMutation({
    mutationFn: () => createAssistTask(applicationId),
    onSuccess: refresh,
  })
  const submit = useMutation({
    mutationFn: () => markApplicationSubmitted(applicationId),
    onSuccess: refresh,
  })

  if (!applicationId) {
    return <p className="text-sm text-[var(--warn)]">Missing application id.</p>
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-[var(--accent)]">
            <Link to="/applications" className="underline">
              Applications
            </Link>{' '}
            / workspace
          </p>
          <h1 className="mt-1 text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
            {String(payload.job_title || job.title || 'Application')}
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            {String(payload.company_name || job.company || '')}
            {app ? ` · ${app.status}` : ''}
            {payload.agent_stage ? ` · ${String(payload.agent_stage)}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {formUrl && (
            <a href={formUrl} target="_blank" rel="noreferrer" className="btn-primary">
              {filled.length ? 'Open company form' : 'Open listing (click Apply)'}
            </a>
          )}
          <Link to="/agent" className="btn-secondary">
            Local agent
          </Link>
        </div>
      </div>

      <p className="panel px-4 py-3 text-sm text-[var(--ink-muted)]">
        {filled.length
          ? 'Local agent filled fields and paused before submit. Open the company form, review, then submit yourself.'
          : typeof payload.message === 'string' && payload.message
            ? payload.message
            : 'If assist shows “Filled” but nothing appears here, it likely stopped on the job description. Open the listing, click Apply, then re-queue Run local assist.'}
      </p>

      {formUrl && (
        <div className="overflow-hidden rounded-[var(--radius)] border border-[var(--line)] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2 text-sm">
            <span className="truncate text-[var(--ink-muted)]">{formUrl}</span>
            <a href={formUrl} target="_blank" rel="noreferrer" className="text-[var(--accent)] underline">
              Open in new tab
            </a>
          </div>
          <iframe
            title="Company application form"
            src={formUrl}
            className="h-[70vh] w-full bg-[var(--paper)]"
            sandbox="allow-forms allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          />
          <p className="px-4 py-2 text-xs text-[var(--ink-muted)]">
            If the frame is blank, the site blocked embedding — use Open company form instead.
          </p>
        </div>
      )}

      {!!filled.length && (
        <div className="panel p-5">
          <h2 className="text-lg font-semibold">Filled by local agent</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {filled.map((f) => (
              <li key={f} className="rounded-full bg-[var(--paper)] px-3 py-1 text-sm">
                {f}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!!manualAnswers.length && (
        <div className="panel p-5">
          <h2 className="text-lg font-semibold">Questions & answers</h2>
          <ul className="mt-3 space-y-3">
            {manualAnswers.map((qa, i) => (
              <li key={i} className="rounded-xl bg-[var(--paper)] px-3 py-2 text-sm">
                <p className="font-medium">{qa.question || 'Question'}</p>
                <p className="text-[var(--ink-muted)]">{qa.answer || '—'}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      <ApplicationReviewPanel applicationId={applicationId} defaultOpen />

      <div className="flex flex-wrap gap-2">
        {app?.status === 'USER_REVIEW' && (
          <button type="button" className="btn-primary" onClick={() => approve.mutate()}>
            Approve
          </button>
        )}
        <button
          type="button"
          className="btn-secondary"
          disabled={assist.isPending}
          onClick={() => assist.mutate()}
        >
          {assist.isPending ? 'Queuing…' : 'Queue / re-queue local fill'}
        </button>
        <button type="button" className="btn-secondary" onClick={() => submit.mutate()}>
          I submitted on the company site
        </button>
      </div>
    </section>
  )
}
