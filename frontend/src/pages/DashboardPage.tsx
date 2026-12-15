import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { BrowserAgentStatus } from '../components/BrowserAgentStatus'
import { discoverJobs, fetchHealth, fetchJobStats, fetchSettings } from '../lib/api'

export function DashboardPage() {
  const queryClient = useQueryClient()
  const health = useQuery({ queryKey: ['health'], queryFn: fetchHealth, refetchInterval: 60_000 })
  const stats = useQuery({ queryKey: ['job-stats'], queryFn: fetchJobStats, refetchInterval: 60_000 })
  const settings = useQuery({ queryKey: ['settings'], queryFn: fetchSettings })

  const discover = useMutation({
    mutationFn: () =>
      discoverJobs({ query: 'analyst OR business analyst OR python OR developer', limit: 50 }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
      await queryClient.invalidateQueries({ queryKey: ['job-stats'] })
      await queryClient.invalidateQueries({ queryKey: ['settings'] })
    },
  })

  const openable = (stats.data as { openable_listings?: number } | undefined)?.openable_listings
  const apiWaking =
    health.isLoading ||
    health.isError ||
    (typeof health.data?.status === 'string' && health.data.status !== 'ok')

  return (
    <section className="space-y-6">
      {apiWaking ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {health.isError
            ? 'API is waking or unreachable (free Render sleeps when idle — often shows as a CORS error in the console). Waiting up to ~90s…'
            : 'Connecting to API…'}
          {health.isError ? (
            <button
              type="button"
              className="ml-3 underline"
              onClick={() => {
                void health.refetch()
                void stats.refetch()
                void settings.refetch()
              }}
            >
              Retry now
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[var(--accent)]">Hyd + Bangalore</p>
          <h1
            className="mt-1 text-3xl text-[var(--ink)]"
            style={{ fontFamily: 'Fraunces, Georgia, serif' }}
          >
            Dashboard
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-[var(--ink-muted)]">
            Find jobs → open or help-fill → tick ✓ when you apply. Everything is under Jobs.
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
          to="/jobs"
        />
        <StatCard
          label="Strong matches"
          value={String(stats.data?.strong_matches ?? '—')}
          to="/jobs"
        />
        <StatCard
          label="Pending agent check"
          value={String(stats.data?.pending_verify ?? '—')}
          to="/agent"
        />
        <StatCard
          label="Openable (India)"
          value={String(openable ?? '—')}
          to="/jobs"
        />
        <StatCard
          label="Applied ✓"
          value={String((stats.data as { applied?: number } | undefined)?.applied ?? '—')}
          to="/jobs?tab=applied"
        />
      </div>
      <p className="text-sm text-[var(--ink-muted)]">
        Pipeline: discover → Local agent verifies → Jobs (Open) → tick ✓ Applied when done.
      </p>

      <div className="panel p-5 text-sm text-[var(--ink-muted)]">
        <p className="font-semibold text-[var(--ink)]">How to use</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>
            Open{' '}
            <Link className="text-[var(--accent)] underline" to="/jobs">
              Jobs
            </Link>
          </li>
          <li>
            <strong>Help me fill</strong> (Mac Chrome) or <strong>I’ll apply myself</strong>
          </li>
          <li>
            Tick <strong>✓</strong> beside the role when you’ve applied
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
