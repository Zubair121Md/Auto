import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { AnswerMemoryPanel } from '../components/AnswerMemoryPanel'
import { checkLpa, fetchProfile, saveProfile, saveRoleProfile } from '../lib/api'
import type { Profile, RoleProfile } from '../types/profile'

export function ProfilePage() {
  const queryClient = useQueryClient()
  const profileQuery = useQuery({ queryKey: ['profile'], queryFn: fetchProfile })
  const [draft, setDraft] = useState<Profile | null>(null)
  const [selectedRoleId, setSelectedRoleId] = useState<string>('')
  const [jdText, setJdText] = useState(
    'We are hiring a Business Analyst. Compensation: 8-11 LPA. Hybrid in Bengaluru.',
  )
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (profileQuery.data) {
      setDraft(profileQuery.data)
      if (!selectedRoleId && profileQuery.data.role_profiles.length) {
        setSelectedRoleId(profileQuery.data.role_profiles[0].id)
      }
    }
  }, [profileQuery.data, selectedRoleId])

  const selectedRole = useMemo(
    () => draft?.role_profiles.find((r) => r.id === selectedRoleId) ?? null,
    [draft, selectedRoleId],
  )

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!draft) throw new Error('No profile loaded')
      const { id: _id, role_profiles: _roles, created_at: _c, updated_at: _u, ...payload } = draft
      return saveProfile(payload)
    },
    onSuccess: (data) => {
      queryClient.setQueryData(['profile'], data)
      setDraft(data)
      setMessage('Profile saved.')
    },
    onError: (err: Error) => setMessage(err.message),
  })

  const roleMutation = useMutation({
    mutationFn: async (role: RoleProfile) => saveRoleProfile(role),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['profile'] })
      setMessage('Role requirements saved.')
    },
    onError: (err: Error) => setMessage(err.message),
  })

  const lpaMutation = useMutation({
    mutationFn: async () => {
      if (!selectedRole) throw new Error('Select a role')
      return checkLpa(selectedRole.id, jdText)
    },
  })

  if (profileQuery.isLoading || !draft) {
    return <p className="text-[var(--ink-muted)]">Loading profile…</p>
  }

  return (
    <section className="space-y-8">
      <div>
        <h1 className="text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
          Profile
        </h1>
        <p className="mt-2 max-w-3xl text-[var(--ink-muted)]">
          Maintain verified facts once. Create a separate role track for Business Analyst,
          Python Developer, Software, etc. — each with its own resume, skills, and target LPA.
        </p>
      </div>

      {message && (
        <p className="rounded-lg bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent)]">
          {message}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
          <h2 className="text-lg font-semibold">Candidate details</h2>
          <Field label="Full name">
            <input
              className="input"
              value={draft.full_name}
              onChange={(e) => setDraft({ ...draft, full_name: e.target.value })}
            />
          </Field>
          <Field label="Email">
            <input
              className="input"
              value={draft.email}
              onChange={(e) => setDraft({ ...draft, email: e.target.value })}
            />
          </Field>
          <Field label="Phone">
            <input
              className="input"
              value={draft.phone ?? ''}
              onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
            />
          </Field>
          <Field label="City">
            <input
              className="input"
              value={draft.city ?? ''}
              onChange={(e) => setDraft({ ...draft, city: e.target.value })}
            />
          </Field>
          <Field label="Professional summary">
            <textarea
              className="input min-h-28"
              value={draft.professional_summary}
              onChange={(e) =>
                setDraft({ ...draft, professional_summary: e.target.value })
              }
            />
          </Field>
          <Field label="Skills (comma-separated for quick edit)">
            <input
              className="input"
              value={draft.skills.map((s) => s.name).join(', ')}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  skills: e.target.value
                    .split(',')
                    .map((name) => name.trim())
                    .filter(Boolean)
                    .map((name) => ({
                      name,
                      category: 'technical',
                      proficiency: 'intermediate',
                    })),
                })
              }
            />
          </Field>

          <div className="space-y-2 border-t border-[var(--line)] pt-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold">Experience</h3>
              <button
                type="button"
                className="btn-secondary"
                onClick={() =>
                  setDraft({
                    ...draft,
                    experiences: [
                      ...draft.experiences,
                      {
                        organization: '',
                        job_title: '',
                        employment_type: 'full_time',
                        description: '',
                        verified: true,
                        bullets: [],
                      },
                    ],
                  })
                }
              >
                Add role
              </button>
            </div>
            {draft.experiences.map((exp, idx) => (
              <div key={exp.id || idx} className="space-y-2 rounded-xl bg-[var(--paper)] p-3">
                <Field label="Title">
                  <input
                    className="input"
                    value={exp.job_title}
                    onChange={(e) => {
                      const experiences = [...draft.experiences]
                      experiences[idx] = { ...exp, job_title: e.target.value }
                      setDraft({ ...draft, experiences })
                    }}
                  />
                </Field>
                <Field label="Company">
                  <input
                    className="input"
                    value={exp.organization}
                    onChange={(e) => {
                      const experiences = [...draft.experiences]
                      experiences[idx] = { ...exp, organization: e.target.value }
                      setDraft({ ...draft, experiences })
                    }}
                  />
                </Field>
                <Field label="Description">
                  <textarea
                    className="input min-h-20"
                    value={exp.description}
                    onChange={(e) => {
                      const experiences = [...draft.experiences]
                      experiences[idx] = { ...exp, description: e.target.value }
                      setDraft({ ...draft, experiences })
                    }}
                  />
                </Field>
                <button
                  type="button"
                  className="text-xs text-[var(--warn)]"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      experiences: draft.experiences.filter((_, i) => i !== idx),
                    })
                  }
                >
                  Remove
                </button>
              </div>
            ))}
            {!draft.experiences.length && (
              <p className="text-sm text-[var(--ink-muted)]">
                Add work experience — local agent and review use it when filling forms.
              </p>
            )}
          </div>

          <button
            type="button"
            className="btn-primary"
            onClick={() => saveMutation.mutate()}
            disabled={saveMutation.isPending}
          >
            {saveMutation.isPending ? 'Saving…' : 'Save profile'}
          </button>
        </div>

        <div className="space-y-4 rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Role tracks & LPA</h2>
            <select
              className="input max-w-xs"
              value={selectedRoleId}
              onChange={(e) => setSelectedRoleId(e.target.value)}
            >
              {draft.role_profiles.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </select>
          </div>

          {selectedRole && (
            <>
              <p className="text-sm text-[var(--ink-muted)]">{selectedRole.notes}</p>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Target LPA min">
                  <input
                    type="number"
                    step="0.5"
                    className="input"
                    value={selectedRole.target_lpa_min ?? ''}
                    onChange={(e) =>
                      updateSelectedRole(draft, selectedRole, setDraft, {
                        target_lpa_min: e.target.value === '' ? null : Number(e.target.value),
                      })
                    }
                  />
                </Field>
                <Field label="Target LPA max">
                  <input
                    type="number"
                    step="0.5"
                    className="input"
                    value={selectedRole.target_lpa_max ?? ''}
                    onChange={(e) =>
                      updateSelectedRole(draft, selectedRole, setDraft, {
                        target_lpa_max: e.target.value === '' ? null : Number(e.target.value),
                      })
                    }
                  />
                </Field>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={selectedRole.accept_below_target}
                  onChange={(e) =>
                    updateSelectedRole(draft, selectedRole, setDraft, {
                      accept_below_target: e.target.checked,
                    })
                  }
                />
                Allow applications below my minimum LPA
              </label>
              <Field label="Required skills (comma-separated)">
                <input
                  className="input"
                  value={selectedRole.required_skills_json.join(', ')}
                  onChange={(e) =>
                    updateSelectedRole(draft, selectedRole, setDraft, {
                      required_skills_json: splitList(e.target.value),
                    })
                  }
                />
              </Field>
              <Field label="Preferred skills">
                <input
                  className="input"
                  value={selectedRole.preferred_skills_json.join(', ')}
                  onChange={(e) =>
                    updateSelectedRole(draft, selectedRole, setDraft, {
                      preferred_skills_json: splitList(e.target.value),
                    })
                  }
                />
              </Field>
              <Field label="Must-have job keywords">
                <input
                  className="input"
                  value={selectedRole.must_have_keywords_json.join(', ')}
                  onChange={(e) =>
                    updateSelectedRole(draft, selectedRole, setDraft, {
                      must_have_keywords_json: splitList(e.target.value),
                    })
                  }
                />
              </Field>
              <Field label="Locations">
                <input
                  className="input"
                  value={selectedRole.locations_json.join(', ')}
                  onChange={(e) =>
                    updateSelectedRole(draft, selectedRole, setDraft, {
                      locations_json: splitList(e.target.value),
                    })
                  }
                />
              </Field>
              <button
                type="button"
                className="btn-primary"
                onClick={() => roleMutation.mutate(selectedRole)}
                disabled={roleMutation.isPending}
              >
                Save this role track
              </button>

              <div className="border-t border-[var(--line)] pt-4">
                <h3 className="font-medium">Test LPA vs job description</h3>
                <textarea
                  className="input mt-2 min-h-24"
                  value={jdText}
                  onChange={(e) => setJdText(e.target.value)}
                />
                <button
                  type="button"
                  className="btn-secondary mt-2"
                  onClick={() => lpaMutation.mutate()}
                >
                  Check LPA fit
                </button>
                {lpaMutation.data && (
                  <div className="mt-3 rounded-lg bg-[var(--paper)] p-3 text-sm">
                    <p className="font-semibold capitalize">{lpaMutation.data.status.replace('_', ' ')}</p>
                    <p className="mt-1 text-[var(--ink-muted)]">{lpaMutation.data.explanation}</p>
                    <p className="mt-2">
                      JD LPA: {lpaMutation.data.jd_lpa_min ?? '—'}–{lpaMutation.data.jd_lpa_max ?? '—'}
                      {' · '}
                      Your target: {lpaMutation.data.target_lpa_min ?? '—'}–{lpaMutation.data.target_lpa_max ?? '—'}
                    </p>
                    <p className="mt-1">
                      Resume that will be used: {lpaMutation.data.resume_label ?? 'Not linked yet — upload in Resume Studio'}
                    </p>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <AnswerMemoryPanel />
    </section>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-medium text-[var(--ink)]">{label}</span>
      {children}
    </label>
  )
}

function splitList(value: string): string[] {
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
}

function updateSelectedRole(
  draft: Profile,
  selectedRole: RoleProfile,
  setDraft: (p: Profile) => void,
  patch: Partial<RoleProfile>,
) {
  setDraft({
    ...draft,
    role_profiles: draft.role_profiles.map((role) =>
      role.id === selectedRole.id ? { ...role, ...patch } : role,
    ),
  })
}
