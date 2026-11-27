import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { fetchWorkerStatus, queueVerifyBatch } from '../lib/api'

export function LocalAgentPage() {
  const queryClient = useQueryClient()
  const status = useQuery({
    queryKey: ['worker-status'],
    queryFn: fetchWorkerStatus,
    refetchInterval: 4_000,
  })

  const verify = useMutation({
    mutationFn: () => queueVerifyBatch(12),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['worker-status'] })
      await queryClient.invalidateQueries({ queryKey: ['applications'] })
    },
  })

  const data = status.data
  const online = data?.any_online
  const current = data?.current
  const activity = data?.recent_activity ?? []

  return (
    <section className="space-y-6">
      <div>
        <p className="text-sm font-medium text-[var(--accent)]">Runs on your Mac only</p>
        <h1 className="mt-1 text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
          Local browser agent
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-[var(--ink-muted)]">
          Live view of what Playwright is doing: checking if postings are still open, or filling
          application forms. It never auto-submits — you approve.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          label="Worker"
          value={online ? 'Online' : 'Offline'}
          tone={online ? 'ok' : 'muted'}
        />
        <Metric label="Queued" value={String(data?.queued_tasks ?? '—')} />
        <Metric label="Active" value={String(data?.active_tasks ?? '—')} />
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
            <div className="mt-3 flex flex-wrap gap-2">
              {current.application_id && (
                <Link className="btn-secondary" to="/applications">
                  Open Applications
                </Link>
              )}
              {current.url && (
                <a className="btn-secondary" href={current.url} target="_blank" rel="noreferrer">
                  Open listing
                </a>
              )}
            </div>
          </div>
        ) : (
          <p className="text-sm text-[var(--ink-muted)]">
            Idle — waiting for assist-apply or posting-check tasks.
            {!online && (
              <>
                {' '}
                Start with{' '}
                <code className="text-xs">
                  cd &quot;/Users/zubairishaq/AUtomated jobs/local-agent&quot; && npm run
                  install:service
                </code>
              </>
            )}
          </p>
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
          <Link to="/applications" className="btn-secondary">
            Applications
          </Link>
          <Link to="/jobs" className="btn-secondary">
            Unapplied jobs
          </Link>
        </div>
        <p className="text-xs text-[var(--ink-muted)]">
          Queue posting checks = open real job URLs in Playwright and mark expired ones inactive.
          Assist apply = fill forms from profile/answer memory, then you submit.
        </p>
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
