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
    mutationFn: () => discoverJobs({ query: 'analyst OR business analyst OR python OR developer', limit: 25 }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
      await queryClient.invalidateQueries({ queryKey: ['job-stats'] })
      await queryClient.invalidateQueries({ queryKey: ['settings'] })
    },
  })

  const pendingReview = (apps.data ?? []).filter((a) => a.status === 'USER_REVIEW').length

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
            Discover roles, match them to your resume tracks and LPA targets, then approve before
            anything is submitted.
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
        <StatCard label="Jobs in pipeline" value={String(stats.data?.jobs_total ?? '—')} />
        <StatCard label="Strong matches" value={String(stats.data?.strong_matches ?? '—')} />
        <StatCard label="Interested" value={String(stats.data?.interested ?? '—')} />
        <StatCard label="Openable listings" value={String((stats.data as { openable_listings?: number } | undefined)?.openable_listings ?? '—')} />
        <StatCard label="Awaiting your approval" value={String(pendingReview)} />
      </div>

      <div className="panel p-5 text-sm text-[var(--ink-muted)]">
        <p className="font-semibold text-[var(--ink)]">How to apply</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>
            <Link className="text-[var(--accent)] underline" to="/jobs">
              Jobs
            </Link>{' '}
            → pick a role → <strong>Prepare application</strong>
          </li>
          <li>
            <Link className="text-[var(--accent)] underline" to="/applications">
              Applications
            </Link>{' '}
            → Approve → <strong>Open listing</strong> on the company site
          </li>
          <li>Submit on their site, then mark “I submitted” here</li>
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

        <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
          <h2 className="font-semibold">Your flow</h2>
          <ul className="mt-3 space-y-2 text-sm text-[var(--ink-muted)]">
            <li>✓ Discover + HTTP active check; Playwright verify via local worker</li>
            <li>✓ Match roles (analyst ≈ Analyst) + LPA targets</li>
            <li>✓ Assist apply with ATS adapters + answer memory</li>
            <li>✓ Approve before submit — no job-site passwords in the cloud</li>
          </ul>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to="/jobs" className="btn-secondary">
              Jobs
            </Link>
            <Link to="/applications" className="btn-primary">
              Applications
            </Link>
            <Link to="/profile" className="btn-secondary">
              Profile / LPA
            </Link>
            <Link to="/settings" className="btn-secondary">
              Settings
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-4 shadow-sm">
      <p className="text-xs uppercase tracking-wide text-[var(--ink-muted)]">{label}</p>
      <p className="mt-2 text-3xl font-semibold tracking-tight">{value}</p>
    </div>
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
