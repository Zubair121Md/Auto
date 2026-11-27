import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchWorkerStatus, queueVerifyBatch } from '../lib/api'

export function BrowserAgentStatus() {
  const queryClient = useQueryClient()
  const status = useQuery({
    queryKey: ['worker-status'],
    queryFn: fetchWorkerStatus,
    refetchInterval: 10_000,
    retry: 1,
  })

  const verify = useMutation({
    mutationFn: () => queueVerifyBatch(8),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['worker-status'] })
    },
  })

  const data = status.data
  const online = data?.any_online
  const workers = data?.workers ?? []

  return (
    <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Local browser agent</h2>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Playwright on your Mac — assist apply + posting active checks. Must stay
            running on this machine (LaunchAgent or Terminal).
          </p>
        </div>
        <span
          className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
            online
              ? 'bg-emerald-50 text-emerald-800'
              : 'bg-[var(--paper)] text-[var(--ink-muted)]'
          }`}
        >
          {online ? 'Online' : 'Offline'}
        </span>
      </div>

      {status.isError && (
        <p className="mt-3 text-sm text-[var(--warn)]">
          Could not load worker status. {(status.error as Error).message}
        </p>
      )}

      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-lg bg-[var(--paper)] px-3 py-2">
          <dt className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">Queued</dt>
          <dd className="font-medium">{data?.queued_tasks ?? '—'}</dd>
        </div>
        <div className="rounded-lg bg-[var(--paper)] px-3 py-2">
          <dt className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">Active</dt>
          <dd className="font-medium">{data?.active_tasks ?? '—'}</dd>
        </div>
      </dl>

      <ul className="mt-3 space-y-2 text-sm">
        {workers.map((w) => (
          <li key={w.worker_id} className="rounded-lg bg-[var(--paper)] px-3 py-2">
            <p className="font-medium">
              {w.worker_id}{' '}
              <span className="text-[var(--ink-muted)]">· {w.status}</span>
            </p>
            <p className="text-xs text-[var(--ink-muted)]">
              {w.platform}
              {w.last_seen_at ? ` · seen ${new Date(w.last_seen_at).toLocaleString()}` : ''}
            </p>
          </li>
        ))}
        {!workers.length && !status.isLoading && (
          <li className="text-[var(--ink-muted)] space-y-1">
            <p>No worker heartbeat yet. On this Mac run:</p>
            <pre className="mt-1 overflow-x-auto rounded-lg bg-white p-2 text-[11px] leading-relaxed text-[var(--ink)]">
{`cd "/Users/zubairishaq/AUtomated jobs/local-agent"
npm run install:service`}
            </pre>
            <p className="text-xs">That installs a LaunchAgent so the worker restarts 24/7 while you are logged in.</p>
          </li>
        )}
      </ul>

      <div className="mt-4 space-y-2">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-secondary"
            disabled={verify.isPending}
            onClick={() => verify.mutate()}
          >
            {verify.isPending ? 'Queuing…' : 'Queue posting checks'}
          </button>
          {verify.data && (
            <p className="text-sm text-[var(--accent)]">
              Queued {verify.data.length} Playwright verify task(s)
            </p>
          )}
        </div>
        <p className="text-xs text-[var(--ink-muted)]">
          <strong>Queue posting checks</strong> asks the API to enqueue jobs for your Mac
          worker to open in Playwright and mark expired listings inactive. Needs the worker
          Online first — it does nothing useful while Offline.
        </p>
      </div>
    </div>
  )
}
