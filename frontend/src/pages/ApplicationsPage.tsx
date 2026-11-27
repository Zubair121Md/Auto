import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ExternalListingLink } from '../components/ExternalListingLink'
import {
  approveApplication,
  fetchApplications,
  markApplicationSubmitted,
  updateApplication,
} from '../lib/api'
import { ensureExternalUrl } from '../lib/urls'

export function ApplicationsPage() {
  const queryClient = useQueryClient()
  const apps = useQuery({ queryKey: ['applications'], queryFn: fetchApplications })

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['applications'] })
  }

  const approve = useMutation({
    mutationFn: (id: string) => approveApplication(id),
    onSuccess: refresh,
  })
  const submit = useMutation({
    mutationFn: (id: string) => markApplicationSubmitted(id),
    onSuccess: refresh,
  })
  const saveNotes = useMutation({
    mutationFn: ({ id, notes }: { id: string; notes: string }) =>
      updateApplication(id, { notes, user_edits: { notes } }),
    onSuccess: refresh,
  })

  const list = apps.data ?? []
  const active = list.filter((a) => a.status !== 'SUBMITTED_BY_USER' && a.status !== 'WITHDRAWN')
  const submitted = list.filter((a) => a.status === 'SUBMITTED_BY_USER')

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
          Applications
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-[var(--ink-muted)]">
          ApplyPilot prepares the packet and pauses for you. You open the real company listing,
          submit there, then mark it done here. Nothing is auto-sent.
        </p>
      </div>

      {apps.isLoading && <p className="text-sm text-[var(--ink-muted)]">Loading applications…</p>}
      {apps.isError && (
        <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-800">
          Could not load applications: {(apps.error as Error).message}
        </p>
      )}

      {!apps.isLoading && !list.length && (
        <div className="panel p-6 text-sm text-[var(--ink-muted)]">
          No applications yet.
          <ol className="mt-3 list-decimal space-y-1 pl-5">
            <li>Open Jobs and pick an India role with a real listing URL</li>
            <li>Click <strong>Prepare application</strong></li>
            <li>Approve here, then <strong>Open listing</strong> on the company site</li>
          </ol>
          <div className="mt-4">
            <Link to="/jobs" className="btn-primary">
              Go to Jobs
            </Link>
          </div>
        </div>
      )}

      {!!active.length && (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold">In progress ({active.length})</h2>
          {active.map((app) => (
            <AppCard
              key={app.id}
              app={app}
              onApprove={() => approve.mutate(app.id)}
              onSubmit={() => submit.mutate(app.id)}
              onSaveNotes={(notes) => saveNotes.mutate({ id: app.id, notes })}
            />
          ))}
        </div>
      )}

      {!!submitted.length && (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold text-[var(--ink-muted)]">
            Marked submitted ({submitted.length})
          </h2>
          {submitted.map((app) => (
            <AppCard
              key={app.id}
              app={app}
              onApprove={() => approve.mutate(app.id)}
              onSubmit={() => submit.mutate(app.id)}
              onSaveNotes={(notes) => saveNotes.mutate({ id: app.id, notes })}
            />
          ))}
        </div>
      )}
    </section>
  )
}

function AppCard({
  app,
  onApprove,
  onSubmit,
  onSaveNotes,
}: {
  app: {
    id: string
    status: string
    notes: string
    prepared_payload_json: Record<string, unknown>
    events?: { id: string; event_type: string; description: string }[]
  }
  onApprove: () => void
  onSubmit: () => void
  onSaveNotes: (notes: string) => void
}) {
  const payload = app.prepared_payload_json || {}
  const listing = ensureExternalUrl(
    typeof payload.canonical_url === 'string' ? payload.canonical_url : null,
  )

  return (
    <article className="panel p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            {String(payload.job_title || 'Role')} @ {String(payload.company_name || 'Company')}
          </h2>
          <p className="text-sm text-[var(--ink-muted)]">
            Status: <strong>{app.status}</strong>
            {payload.matched_role ? ` · Resume track: ${payload.matched_role}` : ''}
            {payload.match_score != null ? ` · Score ${payload.match_score}` : ''}
          </p>
        </div>
        <ExternalListingLink href={listing} className="btn-secondary" />
      </div>

      <p className="mt-3 rounded-xl bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent)]">
        {typeof payload.message === 'string' && payload.message
          ? payload.message
          : 'Review, then Approve. Open the company listing yourself to apply — ApplyPilot does not auto-submit.'}
      </p>

      {!listing && (
        <p className="mt-2 text-sm text-[var(--warn)]">
          This entry has no real company URL (often an old test import). Start a new one from Jobs.
        </p>
      )}

      {typeof payload.lpa_fit_explanation === 'string' && payload.lpa_fit_explanation && (
        <p className="mt-2 text-sm text-[var(--ink-muted)]">LPA: {payload.lpa_fit_explanation}</p>
      )}

      <label className="mt-4 block text-sm">
        Notes / edits (learned for later)
        <textarea
          className="input mt-1 min-h-20"
          defaultValue={app.notes}
          onBlur={(e) => {
            if (e.target.value !== app.notes) onSaveNotes(e.target.value)
          }}
        />
      </label>

      <div className="mt-4 flex flex-wrap gap-2">
        {app.status === 'USER_REVIEW' && (
          <button type="button" className="btn-primary" onClick={onApprove}>
            Approve (ready to apply)
          </button>
        )}
        {(app.status === 'READY_TO_APPLY' || app.status === 'USER_REVIEW') && (
          <button type="button" className="btn-secondary" onClick={onSubmit} disabled={!listing}>
            I submitted on the company site
          </button>
        )}
        <Link to="/jobs" className="btn-secondary">
          Find another job
        </Link>
      </div>

      {!!app.events?.length && (
        <ul className="mt-4 space-y-1 border-t border-[var(--line)] pt-3 text-xs text-[var(--ink-muted)]">
          {app.events
            .slice()
            .reverse()
            .slice(0, 5)
            .map((ev) => (
              <li key={ev.id}>
                {ev.event_type}: {ev.description}
              </li>
            ))}
        </ul>
      )}
    </article>
  )
}
