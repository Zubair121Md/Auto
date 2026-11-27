import { useQuery } from '@tanstack/react-query'
import { fetchApplicationReview, suggestAnswer } from '../lib/api'
import { useState } from 'react'

export function ApplicationReviewPanel({ applicationId }: { applicationId: string }) {
  const [open, setOpen] = useState(false)
  const [suggestQ, setSuggestQ] = useState('')
  const [suggestOut, setSuggestOut] = useState('')
  const [suggestBusy, setSuggestBusy] = useState(false)

  const review = useQuery({
    queryKey: ['application-review', applicationId],
    queryFn: () => fetchApplicationReview(applicationId),
    enabled: open,
  })

  const runSuggest = async () => {
    if (!suggestQ.trim()) return
    setSuggestBusy(true)
    try {
      const res = await suggestAnswer(suggestQ.trim())
      setSuggestOut(
        res.answer
          ? `${res.answer}\n\n(confidence ${res.confidence}${res.needs_manual ? ', needs your edit' : ''})`
          : 'No suggestion — answer manually and save to memory.',
      )
    } catch (err) {
      setSuggestOut(err instanceof Error ? err.message : 'Suggest failed')
    } finally {
      setSuggestBusy(false)
    }
  }

  return (
    <div className="mt-4 rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4">
      <button
        type="button"
        className="text-sm font-semibold text-[var(--accent)]"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? 'Hide full review' : 'Show full review (fields + answers)'}
      </button>

      {open && (
        <div className="mt-3 space-y-4 text-sm">
          {review.isLoading && <p className="text-[var(--ink-muted)]">Loading review…</p>}
          {review.isError && (
            <p className="text-[var(--warn)]">{(review.error as Error).message}</p>
          )}
          {review.data && (
            <>
              <div>
                <h3 className="font-semibold">Fields that will be used</h3>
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
                <h3 className="font-semibold">Saved Q&A for this profile</h3>
                <ul className="mt-2 max-h-48 space-y-2 overflow-y-auto">
                  {(review.data.saved_answers ?? []).map((a, i) => (
                    <li key={`${a.question}-${i}`} className="rounded-lg bg-white px-3 py-2">
                      <p className="font-medium">{a.question}</p>
                      <p className="text-[var(--ink-muted)]">{a.answer}</p>
                    </li>
                  ))}
                  {!review.data.saved_answers?.length && (
                    <li className="text-[var(--ink-muted)]">None yet — assist will save them.</li>
                  )}
                </ul>
              </div>

              <div className="space-y-2">
                <h3 className="font-semibold">Try AI / RAG answer</h3>
                <input
                  className="input"
                  placeholder="Paste a form question…"
                  value={suggestQ}
                  onChange={(e) => setSuggestQ(e.target.value)}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={suggestBusy || !suggestQ.trim()}
                  onClick={runSuggest}
                >
                  {suggestBusy ? 'Generating…' : 'Suggest answer'}
                </button>
                {suggestOut && (
                  <pre className="whitespace-pre-wrap rounded-lg bg-white p-3 text-xs">
                    {suggestOut}
                  </pre>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
