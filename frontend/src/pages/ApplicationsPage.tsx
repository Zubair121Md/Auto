import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useState } from 'react'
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

function stageOf(app: { prepared_payload_json: Record<string, unknown> }) {
  return String(app.prepared_payload_json?.agent_stage || '')
}

function isNearSubmit(app: {
  status: string
  prepared_payload_json: Record<string, unknown>
}) {
  const stage = stageOf(app)
  return (
    stage === 'AWAITING_YOUR_SUBMIT' ||
    (app.status === 'READY_TO_APPLY' && Boolean(app.prepared_payload_json?.agent_result))
  )
}

export function ApplicationsPage() {
  const queryClient = useQueryClient()
  const apps = useQuery({ queryKey: ['applications'], queryFn: fetchApplications })
  const [assistMsg, setAssistMsg] = useState('')

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['applications'] })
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
        `Queued for Local agent apply (${task.id}). Open Local agent → Apply queue.`,
      )
      refresh()
    },
    onError: (err: Error) => setAssistMsg(err.message),
  })

  const list = (apps.data ?? []).filter((a) => {
    // Hide bare verify shells that were never prepared
    if (a.status === 'DISCOVERED') {
      const p = a.prepared_payload_json || {}
      return Boolean(p.job_title) && !String(p.message || '').includes('verification')
    }
    return true
  })

  const submitted = list.filter((a) => a.status === 'SUBMITTED_BY_USER')
  const nearSubmit = list.filter(
    (a) => a.status !== 'SUBMITTED_BY_USER' && a.status !== 'WITHDRAWN' && isNearSubmit(a),
  )
  const unapplied = list.filter(
    (a) =>
      a.status !== 'SUBMITTED_BY_USER' &&
      a.status !== 'WITHDRAWN' &&
      !isNearSubmit(a),
  )

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
            Applications
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-[var(--ink-muted)]">
            India only. After Local agent verifies a listing, it is auto-prepared and queued for
            fill. Near submit = filled and paused — use Open form, confirm fields, submit yourself.
          </p>
        </div>
        <Link to="/agent" className="btn-secondary">
          Local agent queues
        </Link>
      </div>

      {assistMsg && (
        <p className="panel px-4 py-3 text-sm text-[var(--accent)]">{assistMsg}</p>
      )}

      {apps.isLoading && <p className="text-sm text-[var(--ink-muted)]">Loading…</p>}
      {apps.isError && (
        <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-800">
          {(apps.error as Error).message}
        </p>
      )}

      <Section title={`Unapplied / in queue (${unapplied.length})`}>
        {!unapplied.length && (
          <p className="text-sm text-[var(--ink-muted)]">
            Nothing in queue. From Jobs → Prepare application (only agent-verified active jobs
            appear there).
          </p>
        )}
        {unapplied.map((app) => (
          <AppCard
            key={app.id}
            app={app}
            mode="unapplied"
            onApprove={() => approve.mutate(app.id)}
            onSubmit={() => submit.mutate(app.id)}
            onAssist={() => assist.mutate(app.id)}
            assisting={assist.isPending}
            onSaveNotes={(notes) => saveNotes.mutate({ id: app.id, notes })}
          />
        ))}
      </Section>

      <Section title={`Applied — near submit / check (${nearSubmit.length})`}>
        <p className="mb-3 text-sm text-[var(--ink-muted)]">
          Local agent stopped before the final submit. Open the form, review, submit yourself,
          then mark submitted.
        </p>
        {!nearSubmit.length && (
          <p className="text-sm text-[var(--ink-muted)]">No forms waiting for your submit yet.</p>
        )}
        {nearSubmit.map((app) => (
          <AppCard
            key={app.id}
            app={app}
            mode="near_submit"
            onApprove={() => approve.mutate(app.id)}
            onSubmit={() => submit.mutate(app.id)}
            onAssist={() => assist.mutate(app.id)}
            assisting={assist.isPending}
            onSaveNotes={(notes) => saveNotes.mutate({ id: app.id, notes })}
          />
        ))}
      </Section>

      <Section title={`Submitted (${submitted.length})`}>
        {!submitted.length && (
          <p className="text-sm text-[var(--ink-muted)]">None marked submitted yet.</p>
        )}
        {submitted.map((app) => (
          <AppCard
            key={app.id}
            app={app}
            mode="submitted"
            onApprove={() => approve.mutate(app.id)}
            onSubmit={() => submit.mutate(app.id)}
            onAssist={() => assist.mutate(app.id)}
            assisting={assist.isPending}
            onSaveNotes={(notes) => saveNotes.mutate({ id: app.id, notes })}
          />
        ))}
      </Section>
    </section>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </div>
  )
}

function AppCard({
  app,
  mode,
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
  }
  mode: 'unapplied' | 'near_submit' | 'submitted'
  onApprove: () => void
  onSubmit: () => void
  onAssist: () => void
  assisting: boolean
  onSaveNotes: (notes: string) => void
}) {
  const payload = app.prepared_payload_json || {}
  const listing = ensureExternalUrl(
    typeof payload.open_form_url === 'string'
      ? payload.open_form_url
      : typeof payload.canonical_url === 'string'
        ? payload.canonical_url
        : null,
  )
  const stage = String(payload.agent_stage || '—')
  const agentResult =
    payload.agent_result && typeof payload.agent_result === 'object'
      ? (payload.agent_result as Record<string, unknown>)
      : {}
  const filled = Array.isArray(agentResult.filled)
    ? agentResult.filled.map(String)
    : []

  return (
    <article className="panel p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to={`/applications/${app.id}`} className="text-lg font-semibold hover:underline">
            {String(payload.job_title || 'Role')} @ {String(payload.company_name || 'Company')}
          </Link>
          <p className="text-sm text-[var(--ink-muted)]">
            Status: <strong>{app.status}</strong>
            {payload.matched_role ? ` · ${payload.matched_role}` : ''}
            {' · '}
            stage: <strong>{stage}</strong>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={`/applications/${app.id}`} className="btn-primary">
            Open workspace
          </Link>
          {listing && mode === 'near_submit' ? (
            <a href={listing} target="_blank" rel="noreferrer" className="btn-secondary">
              Open form in browser
            </a>
          ) : (
            <ExternalListingLink href={listing} className="btn-secondary" />
          )}
        </div>
      </div>

      <p className="mt-3 rounded-xl bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent)]">
        {typeof payload.message === 'string' && payload.message
          ? payload.message
          : 'In queue for assist — local agent fills then stops before submit.'}
      </p>

      {mode === 'near_submit' && listing && (
        <p className="mt-2 text-sm">
          Form URL:{' '}
          <a className="text-[var(--accent)] underline break-all" href={listing} target="_blank" rel="noreferrer">
            {listing}
          </a>
        </p>
      )}

      {!!filled.length && (
        <div className="mt-3 rounded-xl border border-[var(--line)] bg-[var(--paper)] p-3">
          <p className="text-sm font-semibold">What the local agent filled</p>
          <ul className="mt-2 flex flex-wrap gap-1">
            {filled.map((f) => (
              <li key={f} className="rounded-full bg-white px-2.5 py-1 text-xs">
                {f}
              </li>
            ))}
          </ul>
        </div>
      )}

      <ApplicationReviewPanel applicationId={app.id} defaultOpen={mode === 'near_submit'} />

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

      <div className="mt-4 flex flex-wrap gap-2">
        {mode === 'unapplied' && app.status === 'USER_REVIEW' && (
          <button type="button" className="btn-primary" onClick={onApprove}>
            Approve
          </button>
        )}
        {mode === 'unapplied' && (
          <button
            type="button"
            className="btn-primary"
            disabled={!listing || assisting}
            onClick={onAssist}
          >
            {assisting ? 'Queuing…' : 'Queue for local agent fill'}
          </button>
        )}
        {(mode === 'near_submit' || mode === 'unapplied') && (
          <button type="button" className="btn-secondary" onClick={onSubmit} disabled={!listing}>
            I submitted on the company site
          </button>
        )}
        {listing && mode !== 'near_submit' && (
          <a href={listing} target="_blank" rel="noreferrer" className="btn-secondary">
            Open listing
          </a>
        )}
        <Link to="/agent" className="btn-secondary">
          Watch agent
        </Link>
      </div>
    </article>
  )
}
