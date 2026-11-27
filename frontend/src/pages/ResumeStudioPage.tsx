import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { fetchProfile, fetchResumes, uploadResume } from '../lib/api'

export function ResumeStudioPage() {
  const queryClient = useQueryClient()
  const profileQuery = useQuery({ queryKey: ['profile'], queryFn: fetchProfile })
  const resumesQuery = useQuery({ queryKey: ['resumes'], queryFn: fetchResumes })
  const [file, setFile] = useState<File | null>(null)
  const [label, setLabel] = useState('Business Analyst Resume')
  const [roleSlug, setRoleSlug] = useState('business-analyst')
  const [isMaster, setIsMaster] = useState(false)
  const [message, setMessage] = useState('')

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error('Choose a file first')
      return uploadResume({
        file,
        label,
        role_slug: roleSlug || undefined,
        is_master: isMaster,
        link_to_role: Boolean(roleSlug),
      })
    },
    onSuccess: async () => {
      setMessage('Resume uploaded and linked to the selected role track.')
      setFile(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['resumes'] }),
        queryClient.invalidateQueries({ queryKey: ['profile'] }),
      ])
    },
    onError: (err: Error) => setMessage(err.message),
  })

  const roles = profileQuery.data?.role_profiles ?? []

  return (
    <section className="space-y-8">
      <div>
        <h1 className="text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
          Resume Studio
        </h1>
        <p className="mt-2 max-w-3xl text-[var(--ink-muted)]">
          Keep a master resume plus role-specific variants. When ApplyPilot prepares an
          application for Python Developer, it uses the Python resume — not the Business
          Analyst one.
        </p>
      </div>

      {message && (
        <p className="rounded-lg bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent)]">
          {message}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
          <h2 className="text-lg font-semibold">Upload role resume</h2>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Label</span>
            <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Link to role track</span>
            <select
              className="input"
              value={roleSlug}
              onChange={(e) => {
                setRoleSlug(e.target.value)
                const role = roles.find((r) => r.slug === e.target.value)
                if (role) setLabel(`${role.name} Resume`)
              }}
            >
              <option value="">Master / unlinked</option>
              {roles.map((role) => (
                <option key={role.id} value={role.slug}>
                  {role.name} ({role.target_lpa_min ?? '?'}–{role.target_lpa_max ?? '?'} LPA)
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={isMaster}
              onChange={(e) => setIsMaster(e.target.checked)}
            />
            Mark as master resume
          </label>
          <input
            type="file"
            accept=".pdf,.docx,.txt"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <button
            type="button"
            className="btn-primary"
            disabled={!file || uploadMutation.isPending}
            onClick={() => uploadMutation.mutate()}
          >
            {uploadMutation.isPending ? 'Uploading…' : 'Upload resume'}
          </button>
        </div>

        <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
          <h2 className="text-lg font-semibold">Role → resume map</h2>
          <ul className="mt-4 space-y-3">
            {roles.map((role) => {
              const linked = resumesQuery.data?.find((r) => r.id === role.resume_id)
              return (
                <li
                  key={role.id}
                  className="rounded-lg border border-[var(--line)] bg-[var(--paper)] px-3 py-3 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">{role.name}</p>
                    <p className="text-[var(--ink-muted)]">
                      Target {role.target_lpa_min ?? '—'}–{role.target_lpa_max ?? '—'} LPA
                    </p>
                  </div>
                  <p className="mt-1 text-[var(--ink-muted)]">
                    Resume: {linked ? linked.label : 'Not uploaded yet'}
                  </p>
                  <p className="mt-1 text-xs text-[var(--ink-muted)]">
                    Needs: {role.required_skills_json.join(', ') || '—'}
                  </p>
                </li>
              )
            })}
          </ul>
        </div>
      </div>

      <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
        <h2 className="text-lg font-semibold">Uploaded resumes</h2>
        <div className="mt-4 space-y-3">
          {(resumesQuery.data ?? []).map((resume) => (
            <details
              key={resume.id}
              className="rounded-lg border border-[var(--line)] bg-[var(--paper)] p-3"
            >
              <summary className="cursor-pointer font-medium">
                {resume.label}
                {resume.is_master_resume ? ' · Master' : ''}
                {resume.role_slug ? ` · ${resume.role_slug}` : ''}
              </summary>
              <p className="mt-2 text-xs text-[var(--ink-muted)]">{resume.file_name}</p>
              <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap text-xs">
                {resume.parsed_text || 'No extracted text yet.'}
              </pre>
            </details>
          ))}
          {!resumesQuery.data?.length && (
            <p className="text-sm text-[var(--ink-muted)]">No resumes uploaded yet.</p>
          )}
        </div>
      </div>
    </section>
  )
}
