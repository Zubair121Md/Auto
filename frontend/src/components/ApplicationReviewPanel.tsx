import { useQuery } from '@tanstack/react-query'
import { fetchApplicationReview } from '../lib/api'
import { useState } from 'react'

export function ApplicationReviewPanel({
  applicationId,
  defaultOpen = false,
}: {
  applicationId: string
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)

  const review = useQuery({
    queryKey: ['application-review', applicationId],
    queryFn: () => fetchApplicationReview(applicationId),
    enabled: open,
    retry: 1,
  })

  const formUrl =
    (review.data?.packet?.job as { canonical_url?: string } | undefined)?.canonical_url ||
    review.data?.field_preview?.find((f) => f.label === 'Open form URL')?.value

  return (
    <div className="mt-4 rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4">
      <button
        type="button"
        className="text-sm font-semibold text-[var(--accent)]"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? 'Hide full review' : 'Show full review (fields + experience)'}
      </button>

      {open && (
        <div className="mt-3 space-y-4 text-sm">
          {review.isLoading && <p className="text-[var(--ink-muted)]">Loading review…</p>}
          {review.isError && (
            <p className="text-[var(--warn)]">
              Review failed: {(review.error as Error).message}. Try again after the API wakes.
            </p>
          )}
          {review.data && (
            <>
              {formUrl ? (
                <a
                  className="btn-primary inline-flex"
                  href={String(formUrl)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open form
                </a>
              ) : null}

              <div>
                <h3 className="font-semibold">Fields used for fill</h3>
                <ul className="mt-2 space-y-1">
                  {review.data.field_preview.map((f) => (
                    <li key={f.label} className="flex gap-2">
                      <span className="w-28 shrink-0 text-[var(--ink-muted)]">{f.label}</span>
                      <span className="min-w-0 break-words">
                        {f.value ? String(f.value) : '—'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="font-semibold">Experience</h3>
                <ul className="mt-2 space-y-2">
                  {(
                    (review.data as { experiences?: Record<string, unknown>[] }).experiences ||
                    []
                  ).map((e, i) => (
                    <li key={i} className="rounded-lg bg-white px-3 py-2">
                      <p className="font-medium">
                        {String(e.job_title || '')} @ {String(e.organization || '')}
                      </p>
                      <p className="text-xs text-[var(--ink-muted)]">
                        {String(e.start_date || '')} → {String(e.end_date || 'present')}
                      </p>
                      {!!e.description && (
                        <p className="mt-1 text-[var(--ink-muted)]">{String(e.description)}</p>
                      )}
                    </li>
                  ))}
                  {!(review.data as { experiences?: unknown[] }).experiences?.length && (
                    <li className="text-[var(--ink-muted)]">
                      No experience on profile yet — add it under Profile.
                    </li>
                  )}
                </ul>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
