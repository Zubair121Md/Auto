import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  crawlEmployers,
  fetchEmployerStats,
  fetchEmployers,
  fetchPortalListings,
  fetchPortalQueue,
  publishPortalListing,
  rejectPortalListing,
  syncEmployers,
} from '../lib/api'

export function PortalPage() {
  const queryClient = useQueryClient()
  const stats = useQuery({ queryKey: ['employer-stats'], queryFn: fetchEmployerStats })
  const employers = useQuery({
    queryKey: ['employers'],
    queryFn: () => fetchEmployers({ limit: 40 }),
  })
  const queue = useQuery({ queryKey: ['portal-queue'], queryFn: fetchPortalQueue })
  const live = useQuery({
    queryKey: ['portal-live'],
    queryFn: () => fetchPortalListings('published'),
  })

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['employer-stats'] })
    await queryClient.invalidateQueries({ queryKey: ['employers'] })
    await queryClient.invalidateQueries({ queryKey: ['portal-queue'] })
    await queryClient.invalidateQueries({ queryKey: ['portal-live'] })
    await queryClient.invalidateQueries({ queryKey: ['jobs'] })
  }

  const sync = useMutation({ mutationFn: syncEmployers, onSuccess: refresh })
  const crawl = useMutation({
    mutationFn: (opts: { batch_size: number; continuous?: boolean; max_boards?: number }) =>
      crawlEmployers({
        batch_size: opts.batch_size,
        continuous: opts.continuous,
        max_boards: opts.max_boards,
        query: 'analyst OR business analyst OR python OR developer',
      }),
    onSuccess: refresh,
  })
  const publish = useMutation({
    mutationFn: (id: string) => publishPortalListing(id),
    onSuccess: refresh,
  })
  const reject = useMutation({
    mutationFn: (id: string) => rejectPortalListing(id, 'Not a fit'),
    onSuccess: refresh,
  })

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
          Job portal
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-[var(--ink-muted)]">
          Discover from ~6,000 Greenhouse boards (your CSV + mherzog4 seed), plus Lever / Ashby /
          RSS. India-only ingest, extract fields, QC, then approve to publish.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Employer boards" value={String(stats.data?.total ?? '—')} />
        <Stat label="Enabled" value={String(stats.data?.enabled ?? '—')} />
        <Stat label="Awaiting approval" value={String(queue.data?.length ?? '—')} />
        <Stat label="Published live" value={String(live.data?.length ?? '—')} />
      </div>

      {stats.data?.by_ats && (
        <div className="flex flex-wrap gap-2 text-xs">
          {Object.entries(stats.data.by_ats).map(([k, v]) => (
            <span key={k} className="rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[var(--accent)]">
              {k}: {v}
            </span>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-secondary" disabled={sync.isPending} onClick={() => sync.mutate()}>
          {sync.isPending ? 'Syncing…' : 'Sync employer catalog'}
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={crawl.isPending}
          onClick={() => crawl.mutate({ batch_size: 100 })}
        >
          {crawl.isPending ? 'Crawling…' : 'Crawl next 100'}
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={crawl.isPending}
          onClick={() => crawl.mutate({ batch_size: 100, continuous: true, max_boards: 500 })}
        >
          {crawl.isPending ? 'Crawling continuously…' : 'Crawl up to 500 employers (continuous)'}
        </button>
      </div>
      <p className="text-xs text-[var(--ink-muted)]">
        Continuous crawl runs batches back-to-back until 500 boards or none left. Never-crawled
        boards first. If Render times out mid-run, click again — progress is saved per board.
      </p>
      {crawl.data && (
        <p className="rounded-lg bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent)]">
          {crawl.data.message}: +{crawl.data.created} new, {crawl.data.updated} updated
          {crawl.data.errors?.length ? ` · ${crawl.data.errors.length} board errors` : ''}
          {crawl.data.verify_tasks_queued
            ? ` · ${crawl.data.verify_tasks_queued} Playwright checks queued`
            : ''}
        </p>
      )}
      {crawl.isError && (
        <p className="text-sm text-[var(--warn)]">{(crawl.error as Error).message}</p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          <h2 className="text-lg font-semibold">Approval queue</h2>
          {(queue.data ?? []).map((job) => (
            <article key={job.id} className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-4">
              <Link to={`/jobs/${job.id}`} className="font-semibold hover:underline">
                {job.job_title}
              </Link>
              <p className="text-sm text-[var(--ink-muted)]">
                {job.company_name} · {job.location} · {job.portal_status}
              </p>
              {Array.isArray(job.extracted_json?.skills) && (
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  Skills: {(job.extracted_json!.skills as string[]).slice(0, 8).join(', ')}
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="btn-primary" onClick={() => publish.mutate(job.id)}>
                  Publish
                </button>
                <button type="button" className="btn-secondary" onClick={() => reject.mutate(job.id)}>
                  Reject
                </button>
              </div>
            </article>
          ))}
          {!queue.data?.length && (
            <p className="text-sm text-[var(--ink-muted)]">
              Queue empty — crawl employers to pull listings into QC / approval.
            </p>
          )}
        </div>

        <div className="space-y-3">
          <h2 className="text-lg font-semibold">Live published</h2>
          {(live.data ?? []).map((job) => (
            <article key={job.id} className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-4">
              <Link to={`/jobs/${job.id}`} className="font-semibold hover:underline">
                {job.job_title}
              </Link>
              <p className="text-sm text-[var(--ink-muted)]">
                {job.company_name} · {job.location}
              </p>
            </article>
          ))}
          {!live.data?.length && (
            <p className="text-sm text-[var(--ink-muted)]">No published listings yet.</p>
          )}
        </div>
      </div>

      <div>
        <h2 className="mb-3 text-lg font-semibold">Sample employer boards</h2>
        <div className="overflow-x-auto rounded-[var(--radius)] border border-[var(--line)] bg-white">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-[var(--line)] bg-[var(--paper)] text-xs uppercase text-[var(--ink-muted)]">
              <tr>
                <th className="px-3 py-2">Company</th>
                <th className="px-3 py-2">ATS</th>
                <th className="px-3 py-2">Region</th>
                <th className="px-3 py-2">Last crawl</th>
              </tr>
            </thead>
            <tbody>
              {(employers.data ?? []).map((e) => (
                <tr key={e.id} className="border-b border-[var(--line)]">
                  <td className="px-3 py-2">{e.company_name}</td>
                  <td className="px-3 py-2">{e.ats_type}</td>
                  <td className="px-3 py-2">{e.region_hint}</td>
                  <td className="px-3 py-2">{e.last_status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-4 shadow-sm">
      <p className="text-xs uppercase tracking-wide text-[var(--ink-muted)]">{label}</p>
      <p className="mt-2 text-3xl font-semibold tracking-tight">{value}</p>
    </div>
  )
}
