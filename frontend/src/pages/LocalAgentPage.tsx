import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  deleteAgentTask,
  fetchWorkerStatus,
  queuePilotFill,
  queueVerifyBatch,
  reclaimStaleTasks,
} from '../lib/api'
import type { AgentActivity } from '../lib/api'

export function LocalAgentPage() {
  const queryClient = useQueryClient()
  const status = useQuery({
    queryKey: ['worker-status'],
    queryFn: fetchWorkerStatus,
    refetchInterval: 6_000,
  })

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['worker-status'] })
    await queryClient.invalidateQueries({ queryKey: ['job-stats'] })
    await queryClient.invalidateQueries({ queryKey: ['applications'] })
  }

  const verify = useMutation({
    mutationFn: () => queueVerifyBatch(20),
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
        <p className="text-sm font-medium text-[var(--accent)]">Runs on your Mac only</p>
        <h1 className="mt-1 text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
          Local browser agent
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-[var(--ink-muted)]">
          Posting checks run HTTP-first (fast). Stuck checks auto-reclaim after ~90s — or delete /
          reclaim below.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Worker" value={online ? 'Online' : 'Offline'} tone={online ? 'ok' : 'muted'} />
        <Metric label="Check queue" value={String(checkQueue.length)} />
        <Metric label="Apply queue" value={String(applyQueue.length)} />
        <Metric
          label="Last seen"
          value={
            data?.workers?.[0]?.last_seen_at
              ? new Date(data.workers[0].last_seen_at).toLocaleTimeString()
              : '—'
          }
        />
      </div>

      <div className="panel space-y-3 p-5">
        <h2 className="text-lg font-semibold">What it’s doing now</h2>
        {current ? (
          <div className="rounded-xl bg-[var(--accent-soft)] px-4 py-3 text-sm text-[var(--accent)]">
            <p className="font-semibold">
              {current.action} · {current.status_label}
            </p>
            <p className="mt-1">
              {current.title}
              {current.company ? ` @ ${current.company}` : ''}
            </p>
            {current.detail && <p className="mt-1 opacity-90">{current.detail}</p>}
            <button
              type="button"
              className="btn-secondary mt-3"
              disabled={remove.isPending}
              onClick={() => remove.mutate(current.id)}
            >
              Delete stuck task
            </button>
          </div>
        ) : (
          <p className="text-sm text-[var(--ink-muted)]">Idle — waiting for check or apply tasks.</p>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-primary"
            disabled={verify.isPending || !online}
            onClick={() => verify.mutate()}
          >
            {verify.isPending ? 'Queuing…' : 'Queue posting checks'}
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
        </div>
        {reclaim.data && (
          <p className="text-sm text-[var(--accent)]">Reclaimed {reclaim.data.reclaimed} task(s).</p>
        )}
        {status.isError && (
          <p className="text-sm text-[var(--warn)]">
            {(status.error as Error).message}. If you see max clients / CORS, wait ~20s — DB pool was
            saturated; API is being hardened.
          </p>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <QueuePanel
          title="Queue — posting checks"
          empty="No active checks. Click Queue posting checks."
          rows={checkQueue}
          activity={checkActivity}
          onDelete={(id) => remove.mutate(id)}
          deleting={remove.isPending}
        />
        <QueuePanel
          title="Queue — applications"
          empty="No apply tasks. From Applications → Queue for local agent fill."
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
          <QueueRow key={row.id} row={row} onDelete={onDelete} deleting={deleting} />
        ))}
        {!rows.length && <li className="text-sm text-[var(--ink-muted)]">{empty}</li>}
      </ul>

      <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
        Recent activity
      </h3>
      <ul className="mt-2 space-y-2">
        {recentExtra.map((row) => (
          <QueueRow key={row.id} row={row} onDelete={onDelete} deleting={deleting} />
        ))}
        {!recentExtra.length && !rows.length && (
          <li className="text-sm text-[var(--ink-muted)]">No recent activity.</li>
        )}
        {!recentExtra.length && !!rows.length && (
          <li className="text-sm text-[var(--ink-muted)]">Live items are listed above.</li>
        )}
      </ul>
    </div>
  )
}

function QueueRow({
  row,
  onDelete,
  deleting,
}: {
  row: AgentActivity
  onDelete: (id: string) => void
  deleting: boolean
}) {
  return (
    <li className="rounded-lg bg-[var(--paper)] px-3 py-2 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">
            {row.title}
            {row.company ? ` @ ${row.company}` : ''}
          </p>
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
          onClick={() => onDelete(row.id)}
        >
          Delete
        </button>
      </div>
    </li>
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
