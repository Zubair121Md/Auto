import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { fetchWorkerStatus, queuePilotFill, queueVerifyBatch } from '../lib/api'
import type { AgentActivity } from '../lib/api'

export function LocalAgentPage() {
  const queryClient = useQueryClient()
  const status = useQuery({
    queryKey: ['worker-status'],
    queryFn: fetchWorkerStatus,
    refetchInterval: 4_000,
  })

  const verify = useMutation({
    mutationFn: () => queueVerifyBatch(20),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['worker-status'] })
      await queryClient.invalidateQueries({ queryKey: ['job-stats'] })
    },
  })

  const pilot = useMutation({
    mutationFn: () => queuePilotFill(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['worker-status'] })
      await queryClient.invalidateQueries({ queryKey: ['applications'] })
    },
  })

  const data = status.data
  const online = data?.any_online
  const current = data?.current
  const checkQueue = data?.check_queue ?? []
  const applyQueue = data?.apply_queue ?? []
  const activity = data?.recent_activity ?? []

  return (
    <section className="space-y-6">
      <div>
        <p className="text-sm font-medium text-[var(--accent)]">Runs on your Mac only</p>
        <h1 className="mt-1 text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
          Local browser agent
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-[var(--ink-muted)]">
          Two queues: <strong>posting checks</strong> (only then jobs appear in Jobs) and{' '}
          <strong>applications</strong> (fill forms, stop before submit). Never stores passwords;
          never auto-submits.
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
            disabled={pilot.isPending || !online}
            onClick={() => pilot.mutate()}
          >
            {pilot.isPending ? 'Starting…' : 'Run fill pilot'}
          </button>
          <Link to="/applications" className="btn-secondary">
            Applications
          </Link>
        </div>
        <p className="text-xs text-[var(--ink-muted)]">
          <strong>Queue posting checks</strong> — Playwright opens listings; inactive ones never
          enter Jobs. <strong>Run fill pilot</strong> — opens a real Greenhouse page and fills
          profile fields to prove adapters work (still stops before submit).
        </p>
        {pilot.data && (
          <p className="text-sm text-[var(--accent)]">
            Pilot queued ({pilot.data.id}). Watch Apply queue below.
          </p>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <QueuePanel
          title="Queue — posting checks"
          empty="No active checks. Click Queue posting checks."
          rows={checkQueue}
        />
        <QueuePanel
          title="Queue — applications"
          empty="No apply tasks. From Applications → Queue for local agent fill."
          rows={applyQueue}
        />
      </div>

      <div className="panel p-5">
        <h2 className="text-lg font-semibold">Activity log</h2>
        <ul className="mt-3 space-y-2">
          {activity.map((row) => (
            <li
              key={row.id}
              className="rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-3 text-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium">
                    {row.action}
                    <span className="text-[var(--ink-muted)]"> · {row.status_label}</span>
                  </p>
                  <p className="text-[var(--ink-muted)]">
                    {row.title}
                    {row.company ? ` @ ${row.company}` : ''}
                  </p>
                  {row.detail && <p className="mt-1 text-xs">{row.detail}</p>}
                </div>
                <p className="text-xs text-[var(--ink-muted)]">
                  {row.updated_at ? new Date(row.updated_at).toLocaleString() : ''}
                </p>
              </div>
            </li>
          ))}
          {!activity.length && !status.isLoading && (
            <li className="text-sm text-[var(--ink-muted)]">No tasks yet.</li>
          )}
        </ul>
      </div>
    </section>
  )
}

function QueuePanel({
  title,
  empty,
  rows,
}: {
  title: string
  empty: string
  rows: AgentActivity[]
}) {
  return (
    <div className="panel p-5">
      <h2 className="text-lg font-semibold">{title}</h2>
      <ul className="mt-3 space-y-2">
        {rows.map((row) => (
          <li key={row.id} className="rounded-lg bg-[var(--paper)] px-3 py-2 text-sm">
            <p className="font-medium">
              {row.title}
              {row.company ? ` @ ${row.company}` : ''}
            </p>
            <p className="text-xs text-[var(--ink-muted)]">{row.status_label}</p>
          </li>
        ))}
        {!rows.length && <li className="text-sm text-[var(--ink-muted)]">{empty}</li>}
      </ul>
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
