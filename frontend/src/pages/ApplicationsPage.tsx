import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { useState } from 'react'
import { AnswerMemoryPanel } from '../components/AnswerMemoryPanel'
import { ApplicationReviewPanel } from '../components/ApplicationReviewPanel'
import { ExternalListingLink } from '../components/ExternalListingLink'
import {
  approveApplication,
  createAssistTask,
  fetchApplications,
  markApplicationSubmitted,
  updateApplication,
} from '../lib/api'
import { ensureExternalUrl } from '../lib/urls'

export function ApplicationsPage() {
  const queryClient = useQueryClient()
  const [searchParams] = useSearchParams()
  const statusFilter = searchParams.get('status') || ''
  const apps = useQuery({ queryKey: ['applications'], queryFn: fetchApplications })
  const [assistMsg, setAssistMsg] = useState('')

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['applications'] })
    await queryClient.invalidateQueries({ queryKey: ['answer-memory'] })
    await queryClient.invalidateQueries({ queryKey: ['worker-status'] })
    await queryClient.invalidateQueries({ queryKey: ['jobs'] })
  }

  const approve = useMutation({
    mutationFn: (id: string) => approveApplication(id),
    onSuccess: refresh,
  })
  const submit = useMutation({
    mutationFn: (id: string) => markApplicationSubmitted(id),
    onSuccess: refresh,
  })
  const saveNotes = useMutation({
    mutationFn: ({ id, notes }: { id: string; notes: string }) =>
      updateApplication(id, { notes, user_edits: { notes } }),
    onSuccess: refresh,
  })
  const assist = useMutation({
    mutationFn: (id: string) => createAssistTask(id),
    onSuccess: (task) => {
      setAssistMsg(
        `Assist queued (${task.id}). Watch Local agent — your Mac worker should pick it up. Or run: npm run assist -- ${task.application_id}`,
      )
      refresh()
    },
    onError: (err: Error) => setAssistMsg(err.message),
  })

  const list = apps.data ?? []
  // Hide verify-shell DISCOVERED rows from main tracker
  const realApps = list.filter((a) => a.status !== 'DISCOVERED')
  const filtered = statusFilter
    ? realApps.filter((a) => a.status === statusFilter)
    : realApps
  const active = filtered.filter(
    (a) => a.status !== 'SUBMITTED_BY_USER' && a.status !== 'WITHDRAWN',
  )
  const submitted = filtered.filter((a) => a.status === 'SUBMITTED_BY_USER')

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
            Applications
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-[var(--ink-muted)]">
            Everything you prepare or assist-apply lands here. Jobs list hides roles you already
            marked submitted.
          </p>
        </div>
        <Link to="/agent" className="btn-secondary">
          Local agent activity
        </Link>
      </div>

      {assistMsg && (
        <pre className="panel whitespace-pre-wrap p-4 text-sm text-[var(--accent)]">{assistMsg}</pre>
      )}

      {apps.isLoading && <p className="text-sm text-[var(--ink-muted)]">Loading…</p>}
      {apps.isError && (
        <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-800">
          {(apps.error as Error).message}
        </p>
      )}

      {!apps.isLoading && !filtered.length && (
        <div className="panel p-6 text-sm text-[var(--ink-muted)]">
          No applications yet. Go to Jobs → Prepare application.
          <div className="mt-4">
            <Link to="/jobs?view=all" className="btn-primary">
              Go to Jobs
            </Link>
          </div>
        </div>
      )}

      {!!active.length && (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold">In progress ({active.length})</h2>
          {active.map((app) => (
            <AppCard
              key={app.id}
              app={app}
              onApprove={() => approve.mutate(app.id)}
              onSubmit={() => submit.mutate(app.id)}
              onAssist={() => assist.mutate(app.id)}
              assisting={assist.isPending}
              onSaveNotes={(notes) => saveNotes.mutate({ id: app.id, notes })}
            />
          ))}
        </div>
      )}

      {!!submitted.length && (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold text-[var(--ink-muted)]">
            Marked submitted ({submitted.length})
          </h2>
          {submitted.map((app) => (
            <AppCard
              key={app.id}
              app={app}
              onApprove={() => approve.mutate(app.id)}
              onSubmit={() => submit.mutate(app.id)}
              onAssist={() => assist.mutate(app.id)}
              assisting={assist.isPending}
              onSaveNotes={(notes) => saveNotes.mutate({ id: app.id, notes })}
            />
          ))}
        </div>
      )}

      <AnswerMemoryPanel />
    </section>
  )
}

function AppCard({
  app,
  onApprove,
  onSubmit,
  onAssist,
  assisting,
  onSaveNotes,
}: {
  app: {
    id: string
    status: string
    notes: string
    prepared_payload_json: Record<string, unknown>
    events?: { id: string; event_type: string; description: string }[]
  }
  onApprove: () => void
  onSubmit: () => void
  onAssist: () => void
  assisting: boolean
  onSaveNotes: (notes: string) => void
}) {
  const payload = app.prepared_payload_json || {}
  const listing = ensureExternalUrl(
    typeof payload.canonical_url === 'string' ? payload.canonical_url : null,
  )
  const agentStage =
    typeof payload.agent_stage === 'string'
      ? payload.agent_stage
      : typeof payload.agent_status === 'string'
        ? String(payload.agent_status)
        : ''

  return (
    <article className="panel p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            {String(payload.job_title || 'Role')} @ {String(payload.company_name || 'Company')}
          </h2>
          <p className="text-sm text-[var(--ink-muted)]">
            Status: <strong>{app.status}</strong>
            {payload.matched_role ? ` · ${payload.matched_role}` : ''}
            {agentStage ? ` · agent: ${agentStage}` : ''}
          </p>
        </div>
        <ExternalListingLink href={listing} className="btn-secondary" />
      </div>

      <p className="mt-3 rounded-xl bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent)]">
        {typeof payload.message === 'string' && payload.message
          ? payload.message
          : 'Approve, then Assist apply — Local agent fills; you submit.'}
      </p>

      {!listing && (
        <p className="mt-2 text-sm text-[var(--warn)]">No real company URL — pick another job.</p>
      )}

      <label className="mt-4 block text-sm">
        Notes
        <textarea
          className="input mt-1 min-h-16"
          defaultValue={app.notes}
          onBlur={(e) => {
            if (e.target.value !== app.notes) onSaveNotes(e.target.value)
          }}
        />
      </label>

      <ApplicationReviewPanel applicationId={app.id} />

      <div className="mt-4 flex flex-wrap gap-2">
        {app.status === 'USER_REVIEW' && (
          <button type="button" className="btn-primary" onClick={onApprove}>
            Approve
          </button>
        )}
        <button
          type="button"
          className="btn-primary"
          disabled={!listing || assisting}
          onClick={onAssist}
        >
          {assisting ? 'Queuing…' : 'Assist apply (local agent)'}
        </button>
        {(app.status === 'READY_TO_APPLY' || app.status === 'USER_REVIEW') && (
          <button type="button" className="btn-secondary" onClick={onSubmit} disabled={!listing}>
            I submitted on the company site
          </button>
        )}
        <Link to="/agent" className="btn-secondary">
          Watch agent
        </Link>
        <Link to="/jobs?view=all" className="btn-secondary">
          Find another job
        </Link>
      </div>
    </article>
  )
}
