import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { discoverJobs, fetchJobs, fetchSettings } from '../lib/api'

type Msg = { role: 'user' | 'assistant'; text: string }

const STARTERS = [
  'Run discovery now',
  'How does approval work?',
  'Which sources run 24/7?',
  'Show strong matches',
]

export function SideChat() {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(true)
  const [input, setInput] = useState('')
  const [messages, setMessages] = useState<Msg[]>([
    {
      role: 'assistant',
      text:
        'I can run continuous discovery (Greenhouse, Lever, Remotive, Arbeitnow, Adzuna), explain match/LPA, and queue jobs for your review. LinkedIn/Naukri login-scraping is not available.',
    },
  ])

  const push = (role: Msg['role'], text: string) =>
    setMessages((prev) => [...prev, { role, text }])

  const discoverMutation = useMutation({
    mutationFn: () =>
      discoverJobs({
        query: 'python OR analyst OR developer OR business',
        limit: 20,
      }),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
      await queryClient.invalidateQueries({ queryKey: ['job-stats'] })
      const parts = Object.entries(result.per_source || {})
        .map(([k, v]) => `${k}:${v.count}`)
        .join(', ')
      push(
        'assistant',
        `Discovery done — +${result.created} new, ${result.updated} updated. ${parts || ''}`,
      )
      if (result.errors?.length) {
        push('assistant', `Some sources skipped: ${result.errors.join('; ')}`)
      }
    },
    onError: (err: Error) => push('assistant', err.message),
  })

  async function handleSend(text: string) {
    const trimmed = text.trim()
    if (!trimmed) return
    push('user', trimmed)
    setInput('')
    const lower = trimmed.toLowerCase()

    if (lower.includes('discover') || lower.includes('run search') || lower.includes('find jobs')) {
      push('assistant', 'Starting multi-source discovery with polite rate limits…')
      discoverMutation.mutate()
      return
    }
    if (lower.includes('approval') || lower.includes('submit')) {
      push(
        'assistant',
        'Mode is semi-automatic by default: I prepare materials / forms, then you approve before submit. Automatic mode only applies where an official integration allows it — never CAPTCHA bypass.',
      )
      return
    }
    if (lower.includes('source') || lower.includes('24/7') || lower.includes('scrape')) {
      push(
        'assistant',
        '24/7 continuous sources: Remotive, Arbeitnow, Greenhouse, Lever, Adzuna (with keys). LinkedIn/Naukri continuous scrape is blocked by their terms — we do not do that.',
      )
      return
    }
    if (lower.includes('strong') || lower.includes('match')) {
      try {
        const jobs = await fetchJobs({ min_score: 55 })
        if (!jobs.length) {
          push('assistant', 'No strong matches yet. Run discovery first.')
          return
        }
        const top = jobs
          .slice(0, 5)
          .map((j) => `• ${j.job_title} @ ${j.company_name} (${j.match_score})`)
          .join('\n')
        push('assistant', `Top matches:\n${top}`)
      } catch (err) {
        push('assistant', err instanceof Error ? err.message : 'Could not load jobs')
      }
      return
    }
    if (lower.includes('status')) {
      try {
        const s = await fetchSettings()
        push(
          'assistant',
          `Mode: ${s.application_mode}. Scheduler: ${s.scheduler.enabled ? `every ${s.scheduler.interval_minutes}m` : 'off'}. Last run: ${s.scheduler.last_run.status || 'idle'}.`,
        )
      } catch (err) {
        push('assistant', err instanceof Error ? err.message : 'Settings unavailable')
      }
      return
    }

    push(
      'assistant',
      'Try: “Run discovery now”, “Which sources run 24/7?”, “Show strong matches”, or open Jobs / Profile from the sidebar.',
    )
  }

  if (!open) {
    return (
      <button
        type="button"
        className="fixed right-4 bottom-4 z-40 rounded-full bg-[var(--ink)] px-4 py-3 text-sm font-semibold text-white shadow-lg"
        onClick={() => setOpen(true)}
      >
        Open chat
      </button>
    )
  }

  return (
    <aside className="fixed inset-y-0 right-0 z-30 flex w-[min(100%,22rem)] flex-col border-l border-[var(--line)] bg-white shadow-xl md:static md:z-0 md:w-[22rem] md:shadow-none">
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
          <div>
            <p className="text-sm font-semibold">ApplyPilot chat</p>
            <p className="text-xs text-[var(--ink-muted)]">Discovery · match · approval</p>
          </div>
          <button
            type="button"
            className="text-xs text-[var(--ink-muted)]"
            onClick={() => setOpen(false)}
          >
            Hide
          </button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {messages.map((m, i) => (
            <div
              key={`${i}-${m.role}`}
              className={[
                'max-w-[95%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap',
                m.role === 'assistant'
                  ? 'bg-[var(--paper)] text-[var(--ink)]'
                  : 'ml-auto bg-[var(--ink)] text-white',
              ].join(' ')}
            >
              {m.text}
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-1 border-t border-[var(--line)] px-3 py-2">
          {STARTERS.map((s) => (
            <button
              key={s}
              type="button"
              className="rounded-full border border-[var(--line)] bg-white px-2 py-1 text-[11px] text-[var(--ink-muted)]"
              onClick={() => void handleSend(s)}
            >
              {s}
            </button>
          ))}
        </div>
        <form
          className="flex gap-2 border-t border-[var(--line)] p-3"
          onSubmit={(e) => {
            e.preventDefault()
            void handleSend(input)
          }}
        >
          <input
            className="input"
            placeholder="Ask or run a command…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button type="submit" className="btn-primary shrink-0">
            Send
          </button>
        </form>
        <p className="px-3 pb-3 text-[11px] text-[var(--ink-muted)]">
          Need profile/LPA?{' '}
          <Link to="/profile" className="text-[var(--accent)]">
            Profile
          </Link>
        </p>
      </div>
    </aside>
  )
}
