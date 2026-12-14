import { NavLink, Outlet } from 'react-router-dom'
import { FmAssistPanel } from './FmAssistPanel'

const navItems = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/jobs', label: 'Jobs' },
  { to: '/agent', label: 'Local agent' },
  { to: '/profile', label: 'Profile' },
  { to: '/resume-studio', label: 'Resumes' },
  { to: '/settings', label: 'Settings' },
  { to: '/portal', label: 'Portal' },
]

export function AppShell() {
  return (
    <div className="min-h-screen md:flex">
      <aside className="sticky top-0 z-20 border-b border-[var(--line)] bg-white/95 backdrop-blur md:flex md:h-screen md:w-64 md:shrink-0 md:flex-col md:border-r md:border-b-0">
        <div className="px-4 py-5 md:px-4">
          <p
            className="text-2xl tracking-tight text-[var(--ink)]"
            style={{ fontFamily: 'Fraunces, Georgia, serif' }}
          >
            ApplyPilot
          </p>
          <p className="mt-1 text-xs font-medium text-[var(--accent)]">
            Hyd + Bangalore · tick when applied
          </p>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-1 md:flex-col md:overflow-visible md:px-3">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                [
                  'rounded-xl px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors',
                  isActive
                    ? 'bg-[var(--accent)] text-white shadow-sm'
                    : 'text-[var(--ink-muted)] hover:bg-[var(--accent-soft)] hover:text-[var(--ink)]',
                ].join(' ')
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="hidden px-3 pb-5 md:block">
          <div className="rounded-2xl bg-[var(--saffron-soft)] px-3 py-3 text-xs text-[var(--ink)]">
            Everything lives under Jobs. Tick ✓ after you apply. Agent never auto-submits.
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="flex items-center justify-between border-b border-[var(--line)] bg-white/90 px-4 py-3.5 md:px-8">
          <p className="text-sm text-[var(--ink-muted)]">Personal India job workspace</p>
          <span className="rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent)]">
            Tick ✓ when applied
          </span>
        </header>
        <main className="px-4 py-6 md:px-8 md:py-8">
          <Outlet />
        </main>
        <FmAssistPanel />
      </div>
    </div>
  )
}
