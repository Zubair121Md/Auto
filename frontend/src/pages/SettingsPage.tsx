import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { fetchIntegrations, fetchSettings, updateScheduler } from '../lib/api'

export function SettingsPage() {
  const queryClient = useQueryClient()
  const sourcesQuery = useQuery({ queryKey: ['integrations'], queryFn: fetchIntegrations })
  const settingsQuery = useQuery({ queryKey: ['settings'], queryFn: fetchSettings })
  const [minutes, setMinutes] = useState(60)
  const [note, setNote] = useState('')

  const scheduleMutation = useMutation({
    mutationFn: () => updateScheduler(minutes),
    onSuccess: async (data) => {
      setNote(data.note ?? 'Scheduler updated.')
      await queryClient.invalidateQueries({ queryKey: ['settings'] })
    },
    onError: (err: Error) => setNote(err.message),
  })

  const settings = settingsQuery.data

  return (
    <section className="space-y-8">
      <div>
        <h1 className="text-3xl" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
          Settings & sources
        </h1>
        <p className="mt-2 max-w-3xl text-[var(--ink-muted)]">
          Deploy with Supabase for the database. Timers space out permitted API calls so we
          respect rate limits — not to hide automation or bypass bot checks.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
          <h2 className="text-lg font-semibold">Persistence / Supabase</h2>
          <p className="mt-2 text-sm text-[var(--ink-muted)]">
            DB host: <span className="font-medium text-[var(--ink)]">{settings?.database_host_hint ?? '…'}</span>
          </p>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Supabase keys configured: {settings?.supabase_configured ? 'yes' : 'not yet'}
          </p>
          <p className="mt-3 text-sm text-[var(--ink-muted)]">
            To save everything in the cloud, paste your Supabase Database URI into{' '}
            <code>DATABASE_URL</code> (see <code>DEPLOY.md</code>).
          </p>
        </div>

        <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
          <h2 className="text-lg font-semibold">Search timer (polite pacing)</h2>
          <p className="mt-2 text-sm text-[var(--ink-muted)]">
            Gap between Remotive calls: {settings?.source_request_gap_seconds ?? '—'}s
          </p>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Scheduler: {settings?.scheduler.enabled ? 'enabled' : 'disabled'} · running{' '}
            {settings?.scheduler.running ? 'yes' : 'no'} · every{' '}
            {settings?.scheduler.interval_minutes ?? '—'} min
          </p>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            Last run: {settings?.scheduler.last_run.status || 'idle'}{' '}
            {settings?.scheduler.last_run.detail
              ? `— ${settings.scheduler.last_run.detail}`
              : ''}
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="text-sm">
              Interval (minutes, min 15)
              <input
                type="number"
                min={15}
                className="input mt-1"
                value={minutes}
                onChange={(e) => setMinutes(Number(e.target.value))}
              />
            </label>
            <button
              type="button"
              className="btn-primary"
              onClick={() => scheduleMutation.mutate()}
              disabled={scheduleMutation.isPending}
            >
              Apply timer
            </button>
          </div>
          {note && <p className="mt-2 text-sm text-[var(--accent)]">{note}</p>}
        </div>
      </div>

      <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5 text-sm">
        <h2 className="text-lg font-semibold">Application mode</h2>
        <p className="mt-2 text-[var(--ink-muted)]">
          Current: <strong>{settings?.application_mode ?? 'semi_automatic'}</strong>
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[var(--ink-muted)]">
          <li>
            <strong>semi_automatic</strong> — find, match, prepare/fill; you approve before submit
          </li>
          <li>
            <strong>automatic</strong> — only for explicitly permitted integrations; still no
            CAPTCHA bypass (set APPLICATION_MODE on the server)
          </li>
        </ul>
        <p className="mt-2 text-xs text-[var(--ink-muted)]">
          Continuous sources: {settings?.policy.continuous_sources ?? 'remotive,arbeitnow,greenhouse,lever,adzuna'}
        </p>
      </div>

      <div className="rounded-[var(--radius)] border border-[var(--line)] bg-[var(--accent-soft)] p-5 text-sm">
        <p className="font-semibold text-[var(--accent)]">Safety policy</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[var(--ink)]">
          <li>Human approval required before any final submit (semi-auto)</li>
          <li>No CAPTCHA / MFA bypass</li>
          <li>No LinkedIn/Naukri login scraping</li>
          <li>24/7 discovery uses official APIs only with polite pacing</li>
        </ul>
      </div>

      <div className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5 text-sm text-[var(--ink-muted)]">
        <p className="font-semibold text-[var(--ink)]">Quick source guide</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            <strong>Always on</strong> — Remotive, Arbeitnow, Greenhouse, Lever (official APIs).
          </li>
          <li>
            <strong>Adzuna (India)</strong> — set ADZUNA_APP_ID + ADZUNA_APP_KEY on Render; country
            defaults to <code>in</code>.
          </li>
          <li>
            <strong>LinkedIn / Naukri</strong> — unavailable for continuous scrape (even with
            Playwright). Paste a listing via Manual import if you want that role tracked.
          </li>
          <li>
            <strong>Locations</strong> — Jobs defaults to India (+ major cities / remote). Tune role
            tracks in Profile.
          </li>
        </ul>
      </div>

      <div className="space-y-3">
        {(sourcesQuery.data ?? []).map((src) => (
          <article
            key={src.id}
            className="rounded-[var(--radius)] border border-[var(--line)] bg-white p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">{src.display_name}</h2>
                <p className="text-sm text-[var(--ink-muted)]">
                  {src.access_method}
                  {src.base_url ? ` · ${src.base_url}` : ''}
                </p>
              </div>
              <span
                className={[
                  'rounded-full px-3 py-1 text-xs font-semibold',
                  src.status === 'Available'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : src.status === 'Requires configuration'
                      ? 'bg-amber-50 text-[var(--warn)]'
                      : 'bg-[var(--paper)] text-[var(--ink-muted)]',
                ].join(' ')}
              >
                {src.status}
              </span>
            </div>
            <p className="mt-3 text-sm text-[var(--ink-muted)]">{src.reason}</p>
          </article>
        ))}
      </div>
    </section>
  )
}
