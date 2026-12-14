import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { ApplicationReviewPanel } from '../components/ApplicationReviewPanel'
import { BrowserAgentStatus } from '../components/BrowserAgentStatus'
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
    refetchInterval: 15_000,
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
  const skipped = Array.isArray(agentResult.notes)
    ? agentResult.notes.map(String).filter((n) => n.toLowerCase().includes('needs you') || n.toLowerCase().includes('skip'))
    : []
  const pausedAt = typeof agentResult.paused_at === 'string' ? agentResult.paused_at : ''
  const steps = typeof agentResult.steps === 'number' ? agentResult.steps : null
  const kb = (review.data?.packet?.knowledge_base || {}) as {
    loaded?: boolean
    chunk_count?: number
  }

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

  const readyForSubmit = filled.length > 0 && (pausedAt === 'submit' || payload.agent_stage === 'AWAITING_YOUR_SUBMIT')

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
            {steps != null ? ` · ${steps} step(s)` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {formUrl && (
            <a href={formUrl} target="_blank" rel="noreferrer" className="btn-primary">
              {readyForSubmit ? 'Open form to Submit' : 'Open listing / apply page'}
            </a>
          )}
          <Link to="/agent" className="btn-secondary">
            Local agent
          </Link>
        </div>
      </div>

      <p className="panel px-4 py-3 text-sm text-[var(--ink-muted)]">
        {readyForSubmit
          ? 'Local agent filled the form and stopped at Submit. Use the Chromium window on your Mac (or Open form) to review and click Submit yourself.'
          : typeof payload.message === 'string' && payload.message
            ? payload.message
            : 'Filling happens in a visible Chromium window on your Mac — not inside this page. Stripe/Greenhouse/Lever block embedding, so there is no iframe here.'}
      </p>

      <BrowserAgentStatus />

      <div className="panel p-5">
        <h2 className="text-lg font-semibold">How assist works</h2>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-[var(--ink-muted)]">
          <li>Queue local fill — worker opens the real company page</li>
          <li>Clicks Apply, fills fields from your profile + RAG knowledge base</li>
          <li>Clicks Next / Continue through steps</li>
          <li>Highlights Submit and pauses — you click Submit</li>
        </ol>
        <p className="mt-3 text-xs text-[var(--ink-muted)]">
          RAG knowledge base:{' '}
          {kb.loaded
            ? `loaded (${kb.chunk_count ?? 0} chunks)`
            : 'not loaded yet — redeploy / check docs/candidate'}
        </p>
        {formUrl && (
          <p className="mt-2 break-all text-xs text-[var(--ink-muted)]">
            Form / listing URL:{' '}
            <a href={formUrl} target="_blank" rel="noreferrer" className="text-[var(--accent)] underline">
              {formUrl}
            </a>
          </p>
        )}
      </div>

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
          <h2 className="text-lg font-semibold">Questions & answers (RAG)</h2>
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

      {!!skipped.length && (
        <div className="panel p-5">
          <h2 className="text-lg font-semibold">Needs your input</h2>
          <ul className="mt-2 space-y-1 text-sm text-[var(--ink-muted)]">
            {skipped.slice(0, 12).map((s) => (
              <li key={s}>· {s}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-[var(--ink-muted)]">
            Answer these on Profile → Answer memory, then re-queue fill.
          </p>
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
          className="btn-primary"
          disabled={assist.isPending}
          onClick={() => assist.mutate()}
        >
          {assist.isPending ? 'Queuing…' : 'Queue / re-queue local fill → Submit pause'}
        </button>
        <button type="button" className="btn-secondary" onClick={() => submit.mutate()}>
          I submitted on the company site
        </button>
      </div>
    </section>
  )
}
