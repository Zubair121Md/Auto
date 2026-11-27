import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  approveApplication,
  fetchApplications,
  markApplicationSubmitted,
  updateApplication,
} from '../lib/api'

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

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
          Applications
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-[var(--ink-muted)]">
          Prepared applications pause at <strong>USER_REVIEW</strong>. Approve first, then mark
          submitted after you upload on the company site. Edits you save are learned for later apps.
        </p>
      </div>

      {!apps.data?.length && !apps.isLoading && (
        <div className="rounded-[var(--radius)] border border-dashed border-[var(--line)] bg-white p-6 text-sm text-[var(--ink-muted)]">
          No applications yet. Open a job → <strong>Prepare application</strong>.
          <div className="mt-3">
            <Link to="/jobs" className="btn-primary">
              Go to Jobs
            </Link>
          </div>
        </div>
      )}

      <div className="space-y-4">
        {(apps.data ?? []).map((app) => {
          const payload = app.prepared_payload_json || {}
          return (
            <article
              key={app.id}
              className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5 shadow-sm"
            >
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
                {typeof payload.canonical_url === 'string' && payload.canonical_url && (
                  <a
                    href={payload.canonical_url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary"
                  >
                    Open listing
                  </a>
                )}
              </div>

              <p className="mt-3 rounded-lg bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent)]">
                {typeof payload.message === 'string' && payload.message
                  ? payload.message
                  : 'Review this application. Nothing is submitted until you approve and confirm.'}
              </p>

              {typeof payload.lpa_fit_explanation === 'string' && payload.lpa_fit_explanation && (
                <p className="mt-2 text-sm text-[var(--ink-muted)]">
                  LPA: {payload.lpa_fit_explanation}
                </p>
              )}

              <label className="mt-4 block text-sm">
                Notes / edits (learned for later)
                <textarea
                  className="input mt-1 min-h-20"
                  defaultValue={app.notes}
                  onBlur={(e) => {
                    if (e.target.value !== app.notes) {
                      saveNotes.mutate({ id: app.id, notes: e.target.value })
                    }
                  }}
                />
              </label>

              <div className="mt-4 flex flex-wrap gap-2">
                {app.status === 'USER_REVIEW' && (
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => approve.mutate(app.id)}
                  >
                    Approve (ready to apply)
                  </button>
                )}
                {(app.status === 'READY_TO_APPLY' || app.status === 'USER_REVIEW') && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => submit.mutate(app.id)}
                  >
                    I submitted on the site
                  </button>
                )}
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
        })}
      </div>
    </section>
  )
}
