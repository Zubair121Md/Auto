import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { BrowserAgentStatus } from '../components/BrowserAgentStatus'
import { discoverJobs, fetchApplications, fetchHealth, fetchJobStats, fetchSettings } from '../lib/api'

export function DashboardPage() {
  const queryClient = useQueryClient()
  const health = useQuery({ queryKey: ['health'], queryFn: fetchHealth, refetchInterval: 30_000 })
  const stats = useQuery({ queryKey: ['job-stats'], queryFn: fetchJobStats, refetchInterval: 30_000 })
  const settings = useQuery({ queryKey: ['settings'], queryFn: fetchSettings })
  const apps = useQuery({ queryKey: ['applications'], queryFn: fetchApplications })

  const discover = useMutation({
    mutationFn: () =>
      discoverJobs({ query: 'analyst OR business analyst OR python OR developer', limit: 50 }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
      await queryClient.invalidateQueries({ queryKey: ['job-stats'] })
      await queryClient.invalidateQueries({ queryKey: ['settings'] })
    },
  })

  const pendingReview = (apps.data ?? []).filter((a) => a.status === 'USER_REVIEW').length
  const openable = (stats.data as { openable_listings?: number } | undefined)?.openable_listings

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[var(--accent)]">India-first workspace</p>
          <h1
            className="mt-1 text-3xl text-[var(--ink)]"
            style={{ fontFamily: 'Fraunces, Georgia, serif' }}
          >
            Dashboard
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-[var(--ink-muted)]">
            Click a card to open that list. Discover roles, then prepare → assist → you submit.
          </p>
        </div>
        <button
          type="button"
          className="btn-primary"
          disabled={discover.isPending}
          onClick={() => discover.mutate()}
        >
          {discover.isPending ? 'Discovering…' : 'Run discovery now'}
        </button>
      </div>

      {discover.isError && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
          Discovery failed: {(discover.error as Error).message}
        </p>
      )}
      {discover.data && (
        <p className="rounded-lg bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent)]">
          +{discover.data.created} new · {discover.data.updated} updated
          {discover.data.per_source
            ? ` · ${Object.keys(discover.data.per_source).join(', ')}`
            : ''}
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          label="Verified India jobs"
          value={String(stats.data?.jobs_total ?? '—')}
          to="/jobs?view=all"
        />
        <StatCard
          label="Strong matches"
          value={String(stats.data?.strong_matches ?? '—')}
          to="/jobs?view=all&min_score=55"
        />
        <StatCard
          label="Pending agent check"
          value={String(stats.data?.pending_verify ?? '—')}
          to="/agent"
        />
        <StatCard
          label="Openable (India)"
          value={String(openable ?? '—')}
          to="/jobs?view=all&openable=1"
        />
        <StatCard
          label="Apps awaiting you"
          value={String(pendingReview)}
          to="/applications"
        />
      </div>
      {(stats.data?.verified_any ?? 0) > (stats.data?.jobs_total ?? 0) && (
        <p className="text-sm text-[var(--ink-muted)]">
          {stats.data?.verified_any} listings verified worldwide; {stats.data?.jobs_total} match
          India/remote and show under Jobs. The rest are outside your India feed.
        </p>
      )}

      <div className="panel p-5 text-sm text-[var(--ink-muted)]">
        <p className="font-semibold text-[var(--ink)]">How to apply</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>
            <Link className="text-[var(--accent)] underline" to="/jobs?view=all">
              Jobs
            </Link>{' '}
            → pick a role → <strong>Prepare application</strong>
          </li>
          <li>
            <Link className="text-[var(--accent)] underline" to="/applications">
              Applications
            </Link>{' '}
            → Approve → <strong>Assist apply</strong> (Local agent fills)
          </li>
          <li>
            Watch progress under{' '}
            <Link className="text-[var(--accent)] underline" to="/agent">
              Local agent
            </Link>
            , then submit yourself and mark submitted
          </li>
        </ol>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <BrowserAgentStatus />
        <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
          <h2 className="font-semibold">Live system</h2>
          {health.isError && (
            <p className="mt-2 text-sm text-[var(--warn)]">
              API timed out or sleeping (free Render). Wait ~30–60s and refresh — first wake is
              slow. {(health.error as Error)?.message}
            </p>
          )}
          {health.isLoading && (
            <p className="mt-2 text-sm text-[var(--ink-muted)]">Checking API (may wake Render)…</p>
          )}
          {health.data && (
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <StatusRow label="API" value={health.data.status} />
              <StatusRow label="Database" value={health.data.database} />
              <StatusRow label="Mode" value={settings.data?.application_mode ?? 'semi_automatic'} />
              <StatusRow
                label="Scheduler"
                value={
                  settings.data?.scheduler.enabled
                    ? `every ${settings.data.scheduler.interval_minutes}m`
                    : 'off'
                }
              />
            </dl>
          )}
        </div>
      </div>
    </section>
  )
}

function StatCard({ label, value, to }: { label: string; value: string; to: string }) {
  return (
    <Link
      to={to}
      className="block rounded-[var(--radius)] border border-[var(--line)] bg-white p-4 shadow-sm transition hover:border-[var(--accent)] hover:shadow-md"
    >
      <p className="text-xs uppercase tracking-wide text-[var(--ink-muted)]">{label}</p>
      <p className="mt-2 text-3xl font-semibold tracking-tight">{value}</p>
      <p className="mt-2 text-xs font-medium text-[var(--accent)]">View list →</p>
    </Link>
  )
}

function StatusRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-[var(--paper)] px-3 py-2">
      <dt className="text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  )
}
