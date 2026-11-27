import { NavLink, Outlet } from 'react-router-dom'

const navItems = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/jobs', label: 'Jobs' },
  { to: '/portal', label: 'Portal' },
  { to: '/applications', label: 'Applications' },
  { to: '/profile', label: 'Profile' },
  { to: '/resume-studio', label: 'Resumes' },
  { to: '/analytics', label: 'Analytics' },
  { to: '/settings', label: 'Settings' },
]

export function AppShell() {
  return (
    <div className="min-h-screen bg-[var(--paper)] md:flex">
      <aside className="sticky top-0 z-20 border-b border-[var(--line)] bg-white md:flex md:h-screen md:w-60 md:shrink-0 md:flex-col md:border-r md:border-b-0">
        <div className="px-4 py-4 md:px-3 md:py-5">
          <p
            className="text-xl tracking-tight text-[var(--ink)]"
            style={{ fontFamily: 'Fraunces, Georgia, serif' }}
          >
            ApplyPilot
          </p>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">Find · match · you approve</p>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-1 md:flex-col md:overflow-visible md:px-3">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                [
                  'rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors',
                  isActive
                    ? 'bg-[var(--ink)] text-white'
                    : 'text-[var(--ink-muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]',
                ].join(' ')
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="hidden px-3 pb-4 md:block">
          <div className="rounded-xl bg-[var(--accent-soft)] px-3 py-3 text-xs text-[var(--accent)]">
            India-first discovery. Approval before submit.
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="flex items-center justify-between border-b border-[var(--line)] bg-white/90 px-4 py-3 md:px-8">
          <p className="text-sm text-[var(--ink-muted)]">Personal job workspace</p>
          <span className="rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-medium text-[var(--accent)]">
            Semi-auto · you approve
          </span>
        </header>
        <main className="px-4 py-6 md:px-8 md:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
