import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import {
  getFmJobContext,
  openFmAssist,
  saveAnswerMemory,
  setFmJobContext,
  suggestAnswer,
  type FmJobContext,
} from '../lib/api'

/** Complex situational prompts — separate from automatic form fill. */
const PRESETS = [
  {
    id: 'nontech',
    label: 'Explain technical → non-technical',
    question:
      'Describe a situation where you had to explain a technical problem to someone non-technical. How did you approach it and what was the outcome?',
  },
  {
    id: 'ambiguous',
    label: 'No clear answer / ambiguity',
    question:
      'Tell me about a time you had to figure something out without a clear answer. How did you navigate it?',
  },
  {
    id: 'stakeholder',
    label: 'Stakeholder / requirements',
    question:
      'Tell me about a time you worked with stakeholders to clarify requirements and turn them into a working feature. What did you do and what was the result?',
  },
  {
    id: 'deadline',
    label: 'Deadline pressure',
    question:
      'Describe a situation where you had to deliver under a tight deadline. How did you prioritize and what was the outcome?',
  },
  {
    id: 'data',
    label: 'Messy data / quality',
    question:
      'Tell me about a time you dealt with messy or inconsistent data. How did you approach cleaning or reconciliation, and what changed?',
  },
  {
    id: 'conflict',
    label: 'Disagreement',
    question:
      'Tell me about a time you disagreed with a teammate or stakeholder on a technical or process decision. How did you handle it?',
  },
  {
    id: 'about',
    label: 'Tell me about yourself',
    question: 'Tell me about yourself.',
  },
  {
    id: 'why',
    label: 'Why this role?',
    question: 'Why are you interested in this role / company?',
  },
]

function jobContextText(ctx: FmJobContext | null): string {
  if (!ctx) return ''
  return [
    ctx.title && `Role: ${ctx.title}`,
    ctx.company && `Company: ${ctx.company}`,
    ctx.location && `Location: ${ctx.location}`,
    ctx.url && `URL: ${ctx.url}`,
    ctx.blurb && `Notes: ${ctx.blurb}`,
  ]
    .filter(Boolean)
    .join('\n')
}

export function FmAssistPanel() {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [draft, setDraft] = useState('')
  const [meta, setMeta] = useState('')
  const [jobCtx, setJobCtx] = useState<FmJobContext | null>(() => getFmJobContext())
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<{ question?: string }>).detail
      setOpen(true)
      if (detail?.question) setQuestion(detail.question)
    }
    const onCtx = (e: Event) => {
      setJobCtx((e as CustomEvent<FmJobContext | null>).detail ?? getFmJobContext())
    }
    window.addEventListener('fm-assist-open', onOpen)
    window.addEventListener('fm-job-context', onCtx)
    return () => {
      window.removeEventListener('fm-assist-open', onOpen)
      window.removeEventListener('fm-job-context', onCtx)
    }
  }, [])

  const ctxLine = useMemo(() => jobContextText(jobCtx), [jobCtx])

  const suggest = useMutation({
    mutationFn: (q: string) => suggestAnswer(q.trim(), ctxLine),
    onSuccess: (res) => {
      setDraft(res.answer || '')
      const src = (res.sources || [])
        .slice(0, 3)
        .map((s) => s.title || s.source)
        .filter(Boolean)
        .join(' · ')
      setMeta(
        [
          res.needs_manual ? 'Needs your edit' : 'Draft ready — review before paste',
          `confidence ${Math.round((res.confidence || 0) * 100)}%`,
          src && `sources: ${src}`,
        ]
          .filter(Boolean)
          .join(' · '),
      )
    },
    onError: (err: Error) => {
      setDraft('')
      setMeta(err.message)
    },
  })

  const save = useMutation({
    mutationFn: () => saveAnswerMemory(question.trim(), draft.trim()),
    onSuccess: async () => {
      setMeta('Saved to answer memory for future apps.')
      await queryClient.invalidateQueries({ queryKey: ['answer-memory'] })
    },
    onError: (err: Error) => setMeta(err.message),
  })

  const runPreset = (q: string) => {
    setQuestion(q)
    setDraft('')
    setMeta('')
    setOpen(true)
    suggest.mutate(q)
  }

  const copyDraft = async () => {
    if (!draft.trim()) return
    await navigator.clipboard.writeText(draft)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  return (
    <>
      {/* Floating edge button — always available while applying */}
      <button
        type="button"
        className={[
          'fixed right-0 top-1/3 z-40 rounded-l-xl border border-r-0 border-[var(--line)] bg-[var(--accent)] px-2.5 py-3 text-xs font-semibold text-white shadow-lg',
          open ? 'translate-x-full opacity-0 pointer-events-none' : '',
        ].join(' ')}
        onClick={() => setOpen(true)}
        title="FM answer coach for situational questions"
      >
        FM
        <br />
        Assist
      </button>

      {open && (
        <div
          className="fixed inset-0 z-40 bg-black/20 md:bg-transparent"
          onClick={() => setOpen(false)}
          aria-hidden
        />
      )}

      <aside
        className={[
          'fixed right-0 top-0 z-50 flex h-full w-full max-w-md flex-col border-l border-[var(--line)] bg-white shadow-2xl transition-transform duration-200',
          open ? 'translate-x-0' : 'translate-x-full',
        ].join(' ')}
        aria-hidden={!open}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] px-4 py-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--accent)]">
              FM / LLM assist
            </p>
            <h2 className="text-lg font-semibold" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
              Situational answers
            </h2>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              For complex application questions while you browse the listing. Separate from automatic
              form fill — you copy/paste after review.
            </p>
          </div>
          <button type="button" className="btn-secondary shrink-0" onClick={() => setOpen(false)}>
            Close
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {jobCtx && (
            <div className="rounded-xl bg-[var(--accent-soft)] px-3 py-2 text-xs text-[var(--accent)]">
              <p className="font-semibold">
                Linked job: {jobCtx.title || 'Role'}
                {jobCtx.company ? ` @ ${jobCtx.company}` : ''}
              </p>
              {jobCtx.url && (
                <a
                  className="mt-1 block break-all underline"
                  href={jobCtx.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open listing
                </a>
              )}
              <button
                type="button"
                className="mt-2 underline"
                onClick={() => {
                  setFmJobContext(null)
                  setJobCtx(null)
                }}
              >
                Clear job link
              </button>
            </div>
          )}

          <div>
            <p className="mb-2 text-sm font-semibold">Complex situations</p>
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="rounded-full border border-[var(--line)] bg-[var(--paper)] px-2.5 py-1 text-left text-xs hover:border-[var(--accent)]"
                  onClick={() => runPreset(p.question)}
                  disabled={suggest.isPending}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <label className="block text-sm font-semibold">
            Paste any question from the form
            <textarea
              className="input mt-1 min-h-24 text-sm font-normal"
              placeholder="Paste the employer’s question here…"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
          </label>

          <button
            type="button"
            className="btn-primary w-full"
            disabled={!question.trim() || suggest.isPending}
            onClick={() => suggest.mutate(question)}
          >
            {suggest.isPending ? 'Drafting…' : 'Draft answer (RAG / LLM)'}
          </button>

          {meta && <p className="text-xs text-[var(--ink-muted)]">{meta}</p>}

          <label className="block text-sm font-semibold">
            Draft (edit before paste)
            <textarea
              className="input mt-1 min-h-48 text-sm font-normal leading-relaxed"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Your STAR / situational draft appears here…"
            />
          </label>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary"
              disabled={!draft.trim()}
              onClick={() => void copyDraft()}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={!question.trim() || !draft.trim() || save.isPending}
              onClick={() => save.mutate()}
            >
              {save.isPending ? 'Saving…' : 'Save to memory'}
            </button>
          </div>
        </div>
      </aside>
    </>
  )
}

/** Re-export helpers for Jobs / Open listing buttons */
export { openFmAssist }
