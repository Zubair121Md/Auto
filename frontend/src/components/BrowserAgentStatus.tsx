import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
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
  const current = data?.current

  return (
    <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Local browser agent</h2>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Live Playwright activity on your Mac.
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

      {current ? (
        <div className="mt-3 rounded-xl bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent)]">
          <p className="font-semibold">
            {current.action} · {current.status_label}
          </p>
          <p className="mt-0.5">
            {current.title}
            {current.company ? ` @ ${current.company}` : ''}
          </p>
          {current.detail && <p className="mt-1 text-xs opacity-90">{current.detail}</p>}
        </div>
      ) : (
        <p className="mt-3 text-sm text-[var(--ink-muted)]">
          Idle · queued {data?.queued_tasks ?? 0} · active {data?.active_tasks ?? 0}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <Link to="/agent" className="btn-primary">
          Open Local agent
        </Link>
        <button
          type="button"
          className="btn-secondary"
          disabled={verify.isPending || !online}
          onClick={() => verify.mutate()}
        >
          {verify.isPending ? 'Queuing…' : 'Queue posting checks'}
        </button>
      </div>
    </div>
  )
}
