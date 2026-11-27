import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useEffect, useRef } from 'react'
import {
  deleteAgentTask,
  fetchPendingVerifyJobs,
  fetchWorkerStatus,
  queuePilotFill,
  queueVerifyBatch,
  reclaimStaleTasks,
} from '../lib/api'
import type { AgentActivity } from '../lib/api'

export function LocalAgentPage() {
  const queryClient = useQueryClient()
  const autoQueued = useRef(false)

  const status = useQuery({
    queryKey: ['worker-status'],
    queryFn: fetchWorkerStatus,
    refetchInterval: 6_000,
  })
  const pending = useQuery({
    queryKey: ['pending-verify'],
    queryFn: () => fetchPendingVerifyJobs(30),
    refetchInterval: 20_000,
  })

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['worker-status'] })
    await queryClient.invalidateQueries({ queryKey: ['job-stats'] })
    await queryClient.invalidateQueries({ queryKey: ['applications'] })
    await queryClient.invalidateQueries({ queryKey: ['pending-verify'] })
    await queryClient.invalidateQueries({ queryKey: ['jobs'] })
  }

  const verify = useMutation({
    mutationFn: () => queueVerifyBatch(40),
    onSuccess: refresh,
  })

  const pilot = useMutation({
    mutationFn: () => queuePilotFill(),
    onSuccess: refresh,
  })

  const reclaim = useMutation({
    mutationFn: () => reclaimStaleTasks(),
    onSuccess: refresh,
  })

  const remove = useMutation({
    mutationFn: (id: string) => deleteAgentTask(id),
    onSuccess: refresh,
  })

  // Auto-queue India posting checks when worker is online and pending exist
  useEffect(() => {
    if (autoQueued.current) return
    if (!status.data?.any_online) return
    const pendingCount = status.data.queued_tasks ?? 0
    const indiaPending = pending.data?.length ?? 0
    if (indiaPending > 0 && pendingCount < 5 && !verify.isPending) {
      autoQueued.current = true
      verify.mutate()
    }
  }, [status.data, pending.data, verify])

  const data = status.data
  const online = data?.any_online
  const current = data?.current
  const checkQueue = data?.check_queue ?? []
  const applyQueue = data?.apply_queue ?? []
  const activity = data?.recent_activity ?? []
  const checkActivity = activity.filter((a) => a.task_type === 'verify_posting')
  const applyActivity = activity.filter((a) => a.task_type === 'assist_apply')

  return (
    <section className="space-y-6">
      <div>
        <p className="text-sm font-medium text-[var(--accent)]">India only · Mac worker</p>
        <h1 className="mt-1 text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
          Local browser agent
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-[var(--ink-muted)]">
          Flow: crawl/discover → auto posting checks (India) → verified jobs appear in Jobs →
          auto-queued for form fill → stop before submit with an Open form link.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Worker" value={online ? 'Online' : 'Offline'} tone={online ? 'ok' : 'muted'} />
        <Metric label="Check queue" value={String(checkQueue.length)} />
        <Metric label="Apply queue" value={String(applyQueue.length)} />
        <Metric label="India pending check" value={String(pending.data?.length ?? '—')} />
      </div>

      <div className="panel space-y-3 p-5">
        <h2 className="text-lg font-semibold">What it’s doing now</h2>
        {current ? (
          <ActivityCard
            row={current}
            onDelete={() => remove.mutate(current.id)}
            deleting={remove.isPending}
          />
        ) : (
          <p className="text-sm text-[var(--ink-muted)]">Idle — waiting for India check or apply tasks.</p>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-primary"
            disabled={verify.isPending || !online}
            onClick={() => verify.mutate()}
          >
            {verify.isPending ? 'Queuing…' : 'Queue India posting checks'}
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={reclaim.isPending}
            onClick={() => reclaim.mutate()}
          >
            {reclaim.isPending ? 'Reclaiming…' : 'Unstick stale tasks'}
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={pilot.isPending || !online}
            onClick={() => pilot.mutate()}
          >
            {pilot.isPending ? 'Starting…' : 'Run fill pilot'}
          </button>
          <Link to="/applications" className="btn-secondary">
            Applications
          </Link>
          <Link to="/jobs?view=all" className="btn-secondary">
            Verified Jobs
          </Link>
        </div>
      </div>

      {(pending.data?.length ?? 0) > 0 && (
        <div className="panel p-5">
          <h2 className="text-lg font-semibold">
            Pending India posting checks ({pending.data?.length})
          </h2>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            These are waiting for the worker. They auto-queue when the worker is Online.
          </p>
          <ul className="mt-3 max-h-56 space-y-2 overflow-y-auto text-sm">
            {pending.data?.slice(0, 20).map((j) => (
              <li key={j.id} className="rounded-lg bg-[var(--paper)] px-3 py-2">
                <p className="font-medium">
                  {j.job_title} @ {j.company_name}
                </p>
                <p className="text-xs text-[var(--ink-muted)]">{j.location}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <QueuePanel
          title="Queue — posting checks"
          empty="No active India checks. Crawl/discover auto-queues them when the worker is online."
          rows={checkQueue}
          activity={checkActivity}
          onDelete={(id) => remove.mutate(id)}
          deleting={remove.isPending}
        />
        <QueuePanel
          title="Queue — applications"
          empty="No apply tasks yet. After India verify, fills are auto-queued here."
          rows={applyQueue}
          activity={applyActivity}
          onDelete={(id) => remove.mutate(id)}
          deleting={remove.isPending}
        />
      </div>
    </section>
  )
}

function QueuePanel({
  title,
  empty,
  rows,
  activity,
  onDelete,
  deleting,
}: {
  title: string
  empty: string
  rows: AgentActivity[]
  activity: AgentActivity[]
  onDelete: (id: string) => void
  deleting: boolean
}) {
  const seen = new Set(rows.map((r) => r.id))
  const recentExtra = activity.filter((a) => !seen.has(a.id)).slice(0, 8)

  return (
    <div className="panel p-5">
      <h2 className="text-lg font-semibold">{title}</h2>
      <h3 className="mt-3 text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
        Active / queued
      </h3>
      <ul className="mt-2 space-y-2">
        {rows.map((row) => (
          <li key={row.id}>
            <ActivityCard row={row} onDelete={() => onDelete(row.id)} deleting={deleting} />
          </li>
        ))}
        {!rows.length && <li className="text-sm text-[var(--ink-muted)]">{empty}</li>}
      </ul>
      <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
        Recent activity
      </h3>
      <ul className="mt-2 space-y-2">
        {recentExtra.map((row) => (
          <li key={row.id}>
            <ActivityCard row={row} onDelete={() => onDelete(row.id)} deleting={deleting} />
          </li>
        ))}
        {!recentExtra.length && (
          <li className="text-sm text-[var(--ink-muted)]">No recent activity.</li>
        )}
      </ul>
    </div>
  )
}

function ActivityCard({
  row,
  onDelete,
  deleting,
}: {
  row: AgentActivity
  onDelete: () => void
  deleting: boolean
}) {
  const formUrl = row.open_form_url || row.url
  const filled = (row.filled || []).map(String).filter(Boolean)
  const isApply = row.task_type === 'assist_apply'
  const nearSubmit =
    (row.status === 'awaiting_approval' ||
      row.status_label?.toLowerCase().includes('waiting for you')) &&
    filled.length > 0
  const notFilled =
    isApply &&
    (row.status === 'needs_user' ||
      row.status_label?.toLowerCase().includes('not filled') ||
      (row.status === 'awaiting_approval' && filled.length === 0))

  return (
    <div className="rounded-lg bg-[var(--paper)] px-3 py-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {isApply && row.application_id ? (
            <Link
              to={`/applications/${row.application_id}`}
              className="font-medium text-[var(--ink)] hover:text-[var(--accent)] hover:underline"
            >
              {row.title}
              {row.company ? ` @ ${row.company}` : ''}
            </Link>
          ) : (
            <p className="font-medium">
              {row.title}
              {row.company ? ` @ ${row.company}` : ''}
            </p>
          )}
          <p className="text-xs text-[var(--ink-muted)]">
            {row.status_label}
            {row.detail ? ` · ${row.detail}` : ''}
          </p>
          {row.updated_at && (
            <p className="text-[10px] text-[var(--ink-muted)]">
              {new Date(row.updated_at).toLocaleString()}
            </p>
          )}
        </div>
        <button
          type="button"
          className="shrink-0 text-xs text-[var(--warn)] underline"
          disabled={deleting}
          onClick={onDelete}
        >
          Delete
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {isApply && row.application_id && (
          <Link to={`/applications/${row.application_id}`} className="btn-primary">
            Open application workspace
          </Link>
        )}
        {formUrl && (
          <a href={formUrl} target="_blank" rel="noreferrer" className="btn-secondary">
            {nearSubmit
              ? 'Open form (where it stopped)'
              : notFilled
                ? 'Open listing (click Apply yourself)'
                : 'Open listing'}
          </a>
        )}
      </div>

      {!!filled.length && (
        <div className="mt-3">
          <p className="text-xs font-semibold text-[var(--ink-muted)]">Filled fields</p>
          <ul className="mt-1 flex flex-wrap gap-1">
            {filled.slice(0, 12).map((f) => (
              <li
                key={f}
                className="rounded-full bg-white px-2 py-0.5 text-[11px] text-[var(--ink)]"
              >
                {f}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function Metric({
  label,
  value,
  tone = 'muted',
}: {
  label: string
  value: string
  tone?: 'ok' | 'muted'
}) {
  return (
    <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-4">
      <p className="text-xs uppercase tracking-wide text-[var(--ink-muted)]">{label}</p>
      <p
        className={`mt-2 text-2xl font-semibold ${
          tone === 'ok' ? 'text-emerald-700' : 'text-[var(--ink)]'
        }`}
      >
        {value}
      </p>
    </div>
  )
}
