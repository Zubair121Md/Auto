import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { useMemo, useState } from 'react'
import { ApplicationReviewPanel } from '../components/ApplicationReviewPanel'
import { ExternalListingLink } from '../components/ExternalListingLink'
import {
  approveApplication,
  createAssistTask,
  fetchApplications,
  markApplicationSubmitted,
  markManualEntry,
  updateApplication,
} from '../lib/api'
import { ensureExternalUrl } from '../lib/urls'

type AppRow = {
  id: string
  status: string
  notes: string
  prepared_payload_json: Record<string, unknown>
}

function stageOf(app: AppRow) {
  return String(app.prepared_payload_json?.agent_stage || '')
}

function agentResultOf(app: AppRow) {
  const payload = app.prepared_payload_json || {}
  return payload.agent_result && typeof payload.agent_result === 'object'
    ? (payload.agent_result as Record<string, unknown>)
    : {}
}

function filledOf(app: AppRow) {
  const agentResult = agentResultOf(app)
  return Array.isArray(agentResult.filled) ? agentResult.filled.map(String) : []
}

function isNearSubmit(app: AppRow) {
  const stage = stageOf(app)
  return (
    stage === 'AWAITING_YOUR_SUBMIT' ||
    (app.status === 'READY_TO_APPLY' &&
      Boolean(app.prepared_payload_json?.agent_result) &&
      filledOf(app).length > 0 &&
      stage !== 'MANUAL_ENTRY' &&
      stage !== 'NEEDS_USER')
  )
}

function isManualEntry(app: AppRow) {
  const stage = stageOf(app)
  if (stage === 'MANUAL_ENTRY' || stage === 'NEEDS_USER') return true
  const agentStatus = String(agentResultOf(app).paused_at || '')
  return agentStatus === 'no_form' || agentStatus === 'needs_manual'
}

const TABS = [
  { id: 'unapplied', label: 'Unapplied' },
  { id: 'manual', label: 'Manual entry' },
  { id: 'near', label: 'Near submit' },
  { id: 'submitted', label: 'Submitted' },
] as const

type TabId = (typeof TABS)[number]['id']

export function ApplicationsPage() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const tabParam = searchParams.get('tab') || 'unapplied'
  const tab: TabId = TABS.some((t) => t.id === tabParam) ? (tabParam as TabId) : 'unapplied'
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
      setAssistMsg(`Queued for Local agent apply (${task.id}). Open Local agent → Apply queue.`)
      refresh()
    },
    onError: (err: Error) => setAssistMsg(err.message),
  })
  const toManual = useMutation({
    mutationFn: (id: string) => markManualEntry(id),
    onSuccess: async () => {
      setAssistMsg('Moved to Manual entry.')
      setSearchParams({ tab: 'manual' })
      await refresh()
    },
    onError: (err: Error) => setAssistMsg(err.message),
  })

  const buckets = useMemo(() => {
    const list = (apps.data ?? []).filter((a) => {
      if (a.status === 'DISCOVERED') {
        const p = a.prepared_payload_json || {}
        return Boolean(p.job_title) && !String(p.message || '').includes('verification')
      }
      return true
    }) as AppRow[]

    const submitted = list.filter((a) => a.status === 'SUBMITTED_BY_USER')
    const nearSubmit = list.filter(
      (a) => a.status !== 'SUBMITTED_BY_USER' && a.status !== 'WITHDRAWN' && isNearSubmit(a),
    )
    const manual = list.filter(
      (a) =>
        a.status !== 'SUBMITTED_BY_USER' &&
        a.status !== 'WITHDRAWN' &&
        !isNearSubmit(a) &&
        isManualEntry(a),
    )
    const unapplied = list.filter(
      (a) =>
        a.status !== 'SUBMITTED_BY_USER' &&
        a.status !== 'WITHDRAWN' &&
        !isNearSubmit(a) &&
        !isManualEntry(a),
    )
    return { unapplied, manual, nearSubmit, submitted }
  }, [apps.data])

  const activeList =
    tab === 'manual'
      ? buckets.manual
      : tab === 'near'
        ? buckets.nearSubmit
        : tab === 'submitted'
          ? buckets.submitted
          : buckets.unapplied

  const mode =
    tab === 'manual'
      ? 'manual'
      : tab === 'near'
        ? 'near_submit'
        : tab === 'submitted'
          ? 'submitted'
          : 'unapplied'

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
            Applications
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-[var(--ink-muted)]">
            Unapplied = queue for agent. Manual entry = you fill on the company site (partial fills
            show here). Near submit = agent paused before Submit.
          </p>
        </div>
        <Link to="/agent" className="btn-secondary">
          Local agent queues
        </Link>
      </div>

      {assistMsg && (
        <p className="panel px-4 py-3 text-sm text-[var(--accent)]">{assistMsg}</p>
      )}

      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => {
          const count =
            t.id === 'unapplied'
              ? buckets.unapplied.length
              : t.id === 'manual'
                ? buckets.manual.length
                : t.id === 'near'
                  ? buckets.nearSubmit.length
                  : buckets.submitted.length
          const on = tab === t.id
          return (
            <button
              key={t.id}
              type="button"
              className={on ? 'btn-primary' : 'btn-secondary'}
              onClick={() => setSearchParams({ tab: t.id })}
            >
              {t.label} ({count})
            </button>
          )
        })}
      </div>

      {apps.isLoading && <p className="text-sm text-[var(--ink-muted)]">Loading…</p>}
      {apps.isError && (
        <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-800">
          {(apps.error as Error).message}
        </p>
      )}

      {!apps.isLoading && !activeList.length && (
        <p className="text-sm text-[var(--ink-muted)]">
          {tab === 'manual'
            ? 'Nothing in Manual entry. From Jobs → Manual entry, or move an app here with the button below.'
            : tab === 'near'
              ? 'No forms waiting for your submit yet.'
              : tab === 'submitted'
                ? 'None marked submitted yet.'
                : 'Nothing in queue. From Jobs → Prepare application or Manual entry.'}
        </p>
      )}

      <div className="space-y-3">
        {activeList.map((app) => (
          <AppCard
            key={app.id}
            app={app}
            mode={mode}
            onApprove={() => approve.mutate(app.id)}
            onSubmit={() => submit.mutate(app.id)}
            onAssist={() => assist.mutate(app.id)}
            onManual={() => toManual.mutate(app.id)}
            assisting={assist.isPending}
            manualPending={toManual.isPending}
            onSaveNotes={(notes) => saveNotes.mutate({ id: app.id, notes })}
          />
        ))}
      </div>
    </section>
  )
}

function AppCard({
  app,
  mode,
  onApprove,
  onSubmit,
  onAssist,
  onManual,
  assisting,
  manualPending,
  onSaveNotes,
}: {
  app: AppRow
  mode: 'unapplied' | 'manual' | 'near_submit' | 'submitted'
  onApprove: () => void
  onSubmit: () => void
  onAssist: () => void
  onManual: () => void
  assisting: boolean
  manualPending: boolean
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
  const filled = filledOf(app)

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
          {listing && (mode === 'near_submit' || mode === 'manual') ? (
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
          : mode === 'manual'
            ? 'Manual entry — fill on the company site, then mark submitted.'
            : 'In queue for assist — local agent fills then stops before submit.'}
      </p>

      {(mode === 'near_submit' || mode === 'manual') && listing && (
        <p className="mt-2 text-sm">
          Form URL:{' '}
          <a
            className="break-all text-[var(--accent)] underline"
            href={listing}
            target="_blank"
            rel="noreferrer"
          >
            {listing}
          </a>
        </p>
      )}

      {!!filled.length && (
        <div className="mt-3 rounded-xl border border-[var(--line)] bg-[var(--paper)] p-3">
          <p className="text-sm font-semibold">
            {mode === 'manual' ? 'Filled so far (finish the rest yourself)' : 'What the local agent filled'}
          </p>
          <ul className="mt-2 flex flex-wrap gap-1">
            {filled.map((f) => (
              <li key={f} className="rounded-full bg-white px-2.5 py-1 text-xs">
                {f}
              </li>
            ))}
          </ul>
        </div>
      )}

      <ApplicationReviewPanel
        applicationId={app.id}
        defaultOpen={mode === 'near_submit' || mode === 'manual'}
      />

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
          <>
            <button
              type="button"
              className="btn-primary"
              disabled={!listing || assisting}
              onClick={onAssist}
            >
              {assisting ? 'Queuing…' : 'Queue for local agent fill'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={manualPending}
              onClick={onManual}
            >
              {manualPending ? 'Moving…' : 'Manual entry'}
            </button>
          </>
        )}
        {(mode === 'near_submit' || mode === 'unapplied' || mode === 'manual') && (
          <button type="button" className="btn-secondary" onClick={onSubmit} disabled={!listing}>
            I submitted on the company site
          </button>
        )}
        {listing && mode !== 'near_submit' && mode !== 'manual' && (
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
