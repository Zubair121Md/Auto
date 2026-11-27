import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useState } from 'react'
import { ApplicationReviewPanel } from '../components/ApplicationReviewPanel'
import { ExternalListingLink } from '../components/ExternalListingLink'
import {
  approveApplication,
  createAssistTask,
  fetchAnswerMemory,
  fetchApplications,
  markApplicationSubmitted,
  saveAnswerMemory,
  updateApplication,
} from '../lib/api'
import { ensureExternalUrl } from '../lib/urls'

export function ApplicationsPage() {
  const queryClient = useQueryClient()
  const apps = useQuery({ queryKey: ['applications'], queryFn: fetchApplications })
  const memory = useQuery({ queryKey: ['answer-memory'], queryFn: fetchAnswerMemory })
  const [assistMsg, setAssistMsg] = useState('')
  const [memQ, setMemQ] = useState('')
  const [memA, setMemA] = useState('')

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['applications'] })
    await queryClient.invalidateQueries({ queryKey: ['answer-memory'] })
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
  const assist = useMutation({
    mutationFn: (id: string) => createAssistTask(id),
    onSuccess: (task) => {
      setAssistMsg(
        `Assist task queued (${task.id}). On your Mac run:\ncd local-agent && npm run assist -- ${task.application_id}`,
      )
      refresh()
    },
    onError: (err: Error) => setAssistMsg(err.message),
  })
  const saveMem = useMutation({
    mutationFn: () => saveAnswerMemory(memQ, memA),
    onSuccess: async () => {
      setMemQ('')
      setMemA('')
      await refresh()
    },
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
          Prepare → Assist apply (local browser fills from profile/docs) → you handle login/CAPTCHA
          → you submit. Manual answers are saved and reused next time.
        </p>
      </div>

      {assistMsg && (
        <pre className="panel whitespace-pre-wrap p-4 text-sm text-[var(--accent)]">{assistMsg}</pre>
      )}

      {apps.isLoading && <p className="text-sm text-[var(--ink-muted)]">Loading…</p>}
      {apps.isError && (
        <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-800">
          {(apps.error as Error).message}
        </p>
      )}

      {!apps.isLoading && !list.length && (
        <div className="panel p-6 text-sm text-[var(--ink-muted)]">
          No applications yet. Go to Jobs → Prepare application.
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
              onAssist={() => assist.mutate(app.id)}
              assisting={assist.isPending}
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
              onAssist={() => assist.mutate(app.id)}
              assisting={assist.isPending}
              onSaveNotes={(notes) => saveNotes.mutate({ id: app.id, notes })}
            />
          ))}
        </div>
      )}

      <div className="panel space-y-3 p-5">
        <h2 className="text-lg font-semibold">Answer memory (RAG)</h2>
        <p className="text-sm text-[var(--ink-muted)]">
          Answers you type during assist (or here) are stored and suggested on similar questions
          later — backed by your profile and resume text too.
        </p>
        <label className="block text-sm">
          Question
          <input className="input mt-1" value={memQ} onChange={(e) => setMemQ(e.target.value)} />
        </label>
        <label className="block text-sm">
          Answer
          <textarea className="input mt-1 min-h-20" value={memA} onChange={(e) => setMemA(e.target.value)} />
        </label>
        <button
          type="button"
          className="btn-primary"
          disabled={!memQ.trim() || !memA.trim() || saveMem.isPending}
          onClick={() => saveMem.mutate()}
        >
          Save for future applications
        </button>
        <ul className="mt-3 max-h-64 space-y-2 overflow-y-auto text-sm">
          {(memory.data ?? []).map((m) => (
            <li key={m.id} className="rounded-lg bg-[var(--paper)] px-3 py-2">
              <p className="font-medium">{m.question_raw}</p>
              <p className="text-[var(--ink-muted)]">{m.answer}</p>
              <p className="text-xs text-[var(--ink-muted)]">
                used {m.times_used}× · {m.source}
              </p>
            </li>
          ))}
          {!memory.data?.length && (
            <li className="text-[var(--ink-muted)]">No saved answers yet.</li>
          )}
        </ul>
      </div>
    </section>
  )
}

function AppCard({
  app,
  onApprove,
  onSubmit,
  onAssist,
  assisting,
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
  onAssist: () => void
  assisting: boolean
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
            {payload.matched_role ? ` · ${payload.matched_role}` : ''}
          </p>
        </div>
        <ExternalListingLink href={listing} className="btn-secondary" />
      </div>

      <p className="mt-3 rounded-xl bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent)]">
        {typeof payload.message === 'string' && payload.message
          ? payload.message
          : 'Approve, then Assist apply on your Mac — or Open listing and apply yourself.'}
      </p>

      {!listing && (
        <p className="mt-2 text-sm text-[var(--warn)]">No real company URL — pick another job.</p>
      )}

      <label className="mt-4 block text-sm">
        Notes
        <textarea
          className="input mt-1 min-h-16"
          defaultValue={app.notes}
          onBlur={(e) => {
            if (e.target.value !== app.notes) onSaveNotes(e.target.value)
          }}
        />
      </label>

      <ApplicationReviewPanel applicationId={app.id} />

      <div className="mt-4 flex flex-wrap gap-2">
        {app.status === 'USER_REVIEW' && (
          <button type="button" className="btn-primary" onClick={onApprove}>
            Approve
          </button>
        )}
        <button
          type="button"
          className="btn-primary"
          disabled={!listing || assisting}
          onClick={onAssist}
        >
          {assisting ? 'Queuing…' : 'Assist apply (local agent)'}
        </button>
        {(app.status === 'READY_TO_APPLY' || app.status === 'USER_REVIEW') && (
          <button type="button" className="btn-secondary" onClick={onSubmit} disabled={!listing}>
            I submitted on the company site
          </button>
        )}
        <Link to="/jobs" className="btn-secondary">
          Find another job
        </Link>
      </div>
    </article>
  )
}
