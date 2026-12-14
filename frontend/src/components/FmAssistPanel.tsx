import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  getFmJobContext,
  saveAnswerMemory,
  setFmJobContext,
  suggestAnswer,
  type FmJobContext,
} from '../lib/api'

type ChatRole = 'user' | 'assistant' | 'system'

type ChatMessage = {
  id: string
  role: ChatRole
  text: string
  meta?: string
}

const PRESETS = [
  {
    id: 'nontech',
    label: 'Explain to non-technical',
    question:
      'Describe a situation where you had to explain a technical problem to someone non-technical. How did you approach it and what was the outcome?',
  },
  {
    id: 'ambiguous',
    label: 'No clear answer',
    question:
      'Tell me about a time you had to figure something out without a clear answer. How did you navigate it?',
  },
  {
    id: 'stakeholder',
    label: 'Stakeholders',
    question:
      'Tell me about a time you worked with stakeholders to clarify requirements and turn them into a working feature. What did you do and what was the result?',
  },
  {
    id: 'deadline',
    label: 'Deadline',
    question:
      'Describe a situation where you had to deliver under a tight deadline. How did you prioritize and what was the outcome?',
  },
  {
    id: 'data',
    label: 'Messy data',
    question:
      'Tell me about a time you dealt with messy or inconsistent data. How did you approach cleaning or reconciliation, and what changed?',
  },
  {
    id: 'about',
    label: 'About yourself',
    question: 'Tell me about yourself.',
  },
]

const ALWAYS_ON_KEY = 'fm_assist_always_on'
const OPEN_KEY = 'fm_assist_open'
const CHAT_KEY = 'fm_assist_chat'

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

function loadBool(key: string, fallback = false) {
  try {
    const v = localStorage.getItem(key)
    if (v === null) return fallback
    return v === 'true'
  } catch {
    return fallback
  }
}

function loadChat(): ChatMessage[] {
  try {
    const raw = sessionStorage.getItem(CHAT_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as ChatMessage[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function uid() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

async function draftAnswer(question: string, ctxLine: string) {
  try {
    const local = await fetch('http://127.0.0.1:8787/suggest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, context: ctxLine }),
    })
    if (local.ok) {
      const body = (await local.json()) as { answer?: string; used?: boolean }
      if (body.used && body.answer) {
        return {
          answer: body.answer,
          via: 'mac' as const,
          needs_manual: false,
          confidence: 0.8,
        }
      }
    }
  } catch {
    /* Mac offline */
  }
  const cloud = await suggestAnswer(question, ctxLine)
  return {
    answer: cloud.answer || '',
    via: 'cloud' as const,
    needs_manual: cloud.needs_manual,
    confidence: cloud.confidence,
  }
}

export function FmAssistPanel() {
  const queryClient = useQueryClient()
  const [alwaysOn, setAlwaysOn] = useState(() => loadBool(ALWAYS_ON_KEY, true))
  const [open, setOpen] = useState(() => loadBool(OPEN_KEY, loadBool(ALWAYS_ON_KEY, true)))
  const [input, setInput] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadChat())
  const [jobCtx, setJobCtx] = useState<FmJobContext | null>(() => getFmJobContext())
  const [busy, setBusy] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)

  const ctxLine = useMemo(() => jobContextText(jobCtx), [jobCtx])

  useEffect(() => {
    try {
      localStorage.setItem(ALWAYS_ON_KEY, String(alwaysOn))
      localStorage.setItem(OPEN_KEY, String(open))
      sessionStorage.setItem(CHAT_KEY, JSON.stringify(messages.slice(-40)))
    } catch {
      /* ignore */
    }
  }, [alwaysOn, open, messages])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, open, busy])

  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<{ question?: string }>).detail
      setOpen(true)
      if (detail?.question) void sendUserMessage(detail.question)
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctxLine])

  const saveLast = useMutation({
    mutationFn: async () => {
      const lastUser = [...messages].reverse().find((m) => m.role === 'user')
      const lastAsst = [...messages].reverse().find((m) => m.role === 'assistant')
      if (!lastUser || !lastAsst) throw new Error('Nothing to save yet')
      return saveAnswerMemory(lastUser.text, lastAsst.text)
    },
    onSuccess: async () => {
      setMessages((prev) => [
        ...prev,
        { id: uid(), role: 'system', text: 'Saved last answer to memory for future apps.' },
      ])
      await queryClient.invalidateQueries({ queryKey: ['answer-memory'] })
    },
  })

  async function sendUserMessage(raw: string) {
    const question = raw.trim()
    if (!question || busy) return
    setOpen(true)
    setInput('')
    const userMsg: ChatMessage = { id: uid(), role: 'user', text: question }
    setMessages((prev) => [...prev, userMsg])
    setBusy(true)
    try {
      const res = await draftAnswer(question, ctxLine)
      const meta = [
        res.via === 'mac' ? 'Mac FM' : 'Cloud RAG/LLM',
        res.needs_manual ? 'needs your edit' : 'review before paste',
        `confidence ${Math.round((res.confidence || 0) * 100)}%`,
      ].join(' · ')
      setMessages((prev) => [
        ...prev,
        {
          id: uid(),
          role: 'assistant',
          text: res.answer || 'No draft — try rephrasing or fill this one yourself.',
          meta,
        },
      ])
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: uid(),
          role: 'system',
          text: err instanceof Error ? err.message : 'Draft failed',
        },
      ])
    } finally {
      setBusy(false)
    }
  }

  const copyText = async (text: string) => {
    await navigator.clipboard.writeText(text)
  }

  return (
    <>
      {/* Extension-style launcher — every ApplyPilot route when Always on */}
      {!open && alwaysOn && (
        <button
          type="button"
          className="fixed bottom-5 right-5 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent)] text-sm font-bold text-white shadow-lg"
          onClick={() => setOpen(true)}
          title="FM Assist chat"
        >
          FM
        </button>
      )}

      {/* When Always on is off, still allow reopen via openFmAssist / Jobs */}
      {!open && !alwaysOn && (
        <button
          type="button"
          className="fixed bottom-5 right-5 z-40 flex h-10 w-10 items-center justify-center rounded-full border border-[var(--line)] bg-white text-[10px] font-bold text-[var(--accent)] shadow"
          onClick={() => setOpen(true)}
          title="Open FM Assist"
        >
          FM
        </button>
      )}

      {open && (
        <aside
          className="fixed bottom-0 right-0 z-50 flex h-[min(92vh,720px)] w-full max-w-md flex-col border border-[var(--line)] bg-white shadow-2xl sm:bottom-4 sm:right-4 sm:rounded-2xl"
          aria-label="FM Assist chat"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--accent)]">
                FM Assist · chat
              </p>
              <p className="truncate text-sm text-[var(--ink-muted)]">
                {jobCtx
                  ? `${jobCtx.title || 'Role'}${jobCtx.company ? ` @ ${jobCtx.company}` : ''}`
                  : 'All tabs · paste form questions'}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
                <input
                  type="checkbox"
                  checked={alwaysOn}
                  onChange={(e) => {
                    const on = e.target.checked
                    setAlwaysOn(on)
                    if (on) setOpen(true)
                  }}
                />
                Always on
              </label>
              <button
                type="button"
                className="btn-secondary !px-2 !py-1 text-xs"
                onClick={() => setOpen(false)}
              >
                Hide
              </button>
            </div>
          </div>

          {jobCtx?.url && (
            <div className="border-b border-[var(--line)] bg-[var(--accent-soft)] px-3 py-2 text-xs text-[var(--accent)]">
              Linked listing ·{' '}
              <a href={jobCtx.url} target="_blank" rel="noreferrer" className="underline">
                open
              </a>
              {' · '}
              <button
                type="button"
                className="underline"
                onClick={() => {
                  setFmJobContext(null)
                  setJobCtx(null)
                }}
              >
                clear
              </button>
            </div>
          )}

          <div className="flex gap-1 overflow-x-auto border-b border-[var(--line)] px-3 py-2">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="shrink-0 rounded-full border border-[var(--line)] bg-[var(--paper)] px-2.5 py-1 text-xs"
                disabled={busy}
                onClick={() => void sendUserMessage(p.question)}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
            {!messages.length && (
              <p className="rounded-xl bg-[var(--paper)] px-3 py-2 text-sm text-[var(--ink-muted)]">
                Chat like an assistant: paste a situational question from the application form, or
                tap a preset. When <strong>Always on</strong> is checked, this stays available on
                every ApplyPilot page — and use the Chrome extension for company career sites.
              </p>
            )}
            {messages.map((m) => (
              <div
                key={m.id}
                className={[
                  'max-w-[92%] rounded-2xl px-3 py-2 text-sm leading-relaxed',
                  m.role === 'user'
                    ? 'ml-auto bg-[var(--accent)] text-white'
                    : m.role === 'system'
                      ? 'mx-auto bg-[var(--saffron-soft)] text-[var(--ink)]'
                      : 'mr-auto border border-[var(--line)] bg-[var(--paper)] text-[var(--ink)]',
                ].join(' ')}
              >
                <p className="whitespace-pre-wrap">{m.text}</p>
                {m.meta && (
                  <p className="mt-1 text-[10px] opacity-70">{m.meta}</p>
                )}
                {m.role === 'assistant' && m.text && (
                  <button
                    type="button"
                    className="mt-2 text-[11px] font-semibold underline opacity-80"
                    onClick={() => void copyText(m.text)}
                  >
                    Copy
                  </button>
                )}
              </div>
            ))}
            {busy && (
              <p className="text-xs text-[var(--ink-muted)]">Drafting…</p>
            )}
            <div ref={bottomRef} />
          </div>

          <form
            className="border-t border-[var(--line)] p-3"
            onSubmit={(e) => {
              e.preventDefault()
              void sendUserMessage(input)
            }}
          >
            <textarea
              className="input min-h-[4.5rem] text-sm"
              placeholder="Paste the employer’s question…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void sendUserMessage(input)
                }
              }}
            />
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="submit"
                className="btn-primary"
                disabled={busy || !input.trim()}
              >
                {busy ? '…' : 'Send'}
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={saveLast.isPending || messages.length < 2}
                onClick={() => saveLast.mutate()}
              >
                Save last answer
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setMessages([])}
              >
                Clear chat
              </button>
            </div>
          </form>
        </aside>
      )}
    </>
  )
}

export { openFmAssist } from '../lib/api'
