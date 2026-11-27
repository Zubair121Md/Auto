type PagePlaceholderProps = {
  title: string
  summary: string
  nextPhase: string
}

export function PagePlaceholder({ title, summary, nextPhase }: PagePlaceholderProps) {
  return (
    <section className="space-y-4">
      <div>
        <h1
          className="text-3xl text-[var(--ink)]"
          style={{ fontFamily: 'Fraunces, Georgia, serif' }}
        >
          {title}
        </h1>
        <p className="mt-2 max-w-2xl text-[var(--ink-muted)]">{summary}</p>
      </div>
      <div className="rounded-[var(--radius)] border border-dashed border-[var(--line)] bg-white/70 p-6">
        <p className="text-sm font-medium text-[var(--ink)]">Coming in a later phase</p>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">{nextPhase}</p>
      </div>
    </section>
  )
}
