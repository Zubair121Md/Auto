import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { discoverJobs, fetchHealth, fetchJobStats, fetchSettings } from '../lib/api'

export function DashboardPage() {
  const queryClient = useQueryClient()
  const health = useQuery({ queryKey: ['health'], queryFn: fetchHealth, refetchInterval: 30_000 })
  const stats = useQuery({ queryKey: ['job-stats'], queryFn: fetchJobStats, refetchInterval: 30_000 })
  const settings = useQuery({ queryKey: ['settings'], queryFn: fetchSettings })

  const discover = useMutation({
    mutationFn: () => discoverJobs({ limit: 25 }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
      await queryClient.invalidateQueries({ queryKey: ['job-stats'] })
      await queryClient.invalidateQueries({ queryKey: ['settings'] })
    },
  })

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[var(--accent)]">Command center</p>
          <h1
            className="mt-1 text-3xl text-[var(--ink)]"
            style={{ fontFamily: 'Fraunces, Georgia, serif' }}
          >
            Dashboard
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-[var(--ink-muted)]">
            Continuous discovery across official APIs. Matching uses your role tracks, resumes,
            and LPA targets. Side chat can run discovery without hunting menus.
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

      {discover.data && (
        <p className="rounded-lg bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent)]">
          +{discover.data.created} new · {discover.data.updated} updated
          {discover.data.per_source
            ? ` · ${Object.keys(discover.data.per_source).join(', ')}`
            : ''}
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Jobs in pipeline" value={String(stats.data?.jobs_total ?? '—')} />
        <StatCard label="Strong matches" value={String(stats.data?.strong_matches ?? '—')} />
        <StatCard label="Interested" value={String(stats.data?.interested ?? '—')} />
        <StatCard label="Saved" value={String(stats.data?.saved ?? '—')} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
          <h2 className="font-semibold">Live system</h2>
          {health.isError && (
            <p className="mt-2 text-sm text-[var(--warn)]">API unreachable — check VITE_API_BASE / Render.</p>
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
          <h2 className="font-semibold">Roadmap in product</h2>
          <ul className="mt-3 space-y-2 text-sm text-[var(--ink-muted)]">
            <li>✓ Phase 1 — Profile + multi-source discovery (APIs)</li>
            <li>✓ Phase 2 — Role/LPA matching & ranking</li>
            <li>→ Phase 3 — Playwright form assist + approval queue</li>
            <li>○ Phase 4 — Tracker, reminders, interview prep</li>
            <li>○ Phase 5 — More official integrations</li>
          </ul>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to="/jobs" className="btn-secondary">
              Jobs feed
            </Link>
            <Link to="/profile" className="btn-secondary">
              Edit profile / LPA
            </Link>
            <Link to="/settings" className="btn-secondary">
              Sources & mode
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
