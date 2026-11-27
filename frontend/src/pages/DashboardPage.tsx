import { useQuery } from '@tanstack/react-query'
import { fetchHealth } from '../lib/api'

export function DashboardPage() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
    refetchInterval: 30_000,
  })

  return (
    <section className="space-y-6">
      <div>
        <h1
          className="text-3xl text-[var(--ink)]"
          style={{ fontFamily: 'Fraunces, Georgia, serif' }}
        >
          Dashboard
        </h1>
        <p className="mt-2 max-w-2xl text-[var(--ink-muted)]">
          Discover jobs, prepare materials, pause for your review, then upload only after
          you approve. Edits you make are remembered and reused on later applications.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <StatCard label="Jobs discovered" value="—" hint="Phase 3" />
        <StatCard label="Ready for your review" value="—" hint="Approval queue" />
        <StatCard label="Submitted by you" value="—" hint="Never auto-sent" />
      </div>

      <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">System status</h2>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              Backend health and submission policy
            </p>
          </div>
          {health.isLoading && (
            <span className="text-sm text-[var(--ink-muted)]">Checking…</span>
          )}
          {health.isError && (
            <span className="text-sm text-[var(--warn)]">
              Backend unreachable — start the API on port 8000
            </span>
          )}
          {health.data && (
            <span
              className={[
                'rounded-full px-3 py-1 text-xs font-semibold',
                health.data.status === 'ok'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'bg-amber-50 text-[var(--warn)]',
              ].join(' ')}
            >
              {health.data.status}
            </span>
          )}
        </div>

        {health.data && (
          <dl className="mt-5 grid gap-3 sm:grid-cols-2">
            <StatusRow label="Database" value={health.data.database} />
            <StatusRow label="Environment" value={health.data.app_env} />
            <StatusRow label="AI provider" value={health.data.ai_provider} />
            <StatusRow
              label="Submit only after approval"
              value={
                health.data.require_user_approval_before_submit ? 'Enabled' : 'Disabled'
              }
            />
          </dl>
        )}
      </div>

      <div className="rounded-[var(--radius)] border border-[var(--line)] bg-[var(--accent-soft)] p-6">
        <h2 className="text-lg font-semibold text-[var(--accent)]">How submission works</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-[var(--ink)]">
          <li>ApplyPilot prepares the application and documents.</li>
          <li>You get a clear review message — nothing is uploaded yet.</li>
          <li>Approve to upload, or edit first.</li>
          <li>Your edits are learned and applied to remaining applications.</li>
        </ol>
      </div>
    </section>
  )
}

function StatCard({
  label,
  value,
  hint,
}: {
  label: string
  value: string
  hint: string
}) {
  return (
    <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5 shadow-sm">
      <p className="text-sm text-[var(--ink-muted)]">{label}</p>
      <p className="mt-2 text-3xl font-semibold tracking-tight">{value}</p>
      <p className="mt-1 text-xs text-[var(--ink-muted)]">{hint}</p>
    </div>
  )
}

function StatusRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-[var(--paper)] px-3 py-2">
      <dt className="text-xs uppercase tracking-wide text-[var(--ink-muted)]">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium">{value}</dd>
    </div>
  )
}
