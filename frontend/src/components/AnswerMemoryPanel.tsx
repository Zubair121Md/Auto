import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { fetchAnswerMemory, saveAnswerMemory } from '../lib/api'

export function AnswerMemoryPanel() {
  const queryClient = useQueryClient()
  const memory = useQuery({ queryKey: ['answer-memory'], queryFn: fetchAnswerMemory })
  const [memQ, setMemQ] = useState('')
  const [memA, setMemA] = useState('')

  const saveMem = useMutation({
    mutationFn: () => saveAnswerMemory(memQ, memA),
    onSuccess: async () => {
      setMemQ('')
      setMemA('')
      await queryClient.invalidateQueries({ queryKey: ['answer-memory'] })
    },
  })

  return (
    <div className="panel space-y-3 p-5">
      <h2 className="text-lg font-semibold">Answer memory (RAG)</h2>
      <p className="text-sm text-[var(--ink-muted)]">
        Answers you type during assist (or here) are stored on your profile and suggested on
        similar questions later — also backed by resume text.
      </p>
      <label className="block text-sm">
        Question
        <input className="input mt-1" value={memQ} onChange={(e) => setMemQ(e.target.value)} />
      </label>
      <label className="block text-sm">
        Answer
        <textarea
          className="input mt-1 min-h-20"
          value={memA}
          onChange={(e) => setMemA(e.target.value)}
        />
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
  )
}
