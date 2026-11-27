import { NavLink, Outlet } from 'react-router-dom'
import { SideChat } from './SideChat'

const navItems = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/jobs', label: 'Jobs' },
  { to: '/applications', label: 'Applications' },
  { to: '/profile', label: 'Profile' },
  { to: '/resume-studio', label: 'Resumes' },
  { to: '/analytics', label: 'Analytics' },
  { to: '/settings', label: 'Settings' },
]

export function AppShell() {
  return (
    <div className="flex min-h-screen bg-[var(--paper)]">
      <aside className="hidden w-56 shrink-0 flex-col border-r border-[var(--line)] bg-[rgba(255,255,255,0.92)] px-3 py-5 md:flex">
        <div className="px-2 pb-6">
          <p
            className="text-xl tracking-tight text-[var(--ink)]"
            style={{ fontFamily: 'Fraunces, Georgia, serif' }}
          >
            ApplyPilot
          </p>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">Find · match · you approve</p>
        </div>
        <nav className="flex flex-1 flex-col gap-1">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                [
                  'rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-[var(--ink)] text-white'
                    : 'text-[var(--ink-muted)] hover:bg-white hover:text-[var(--ink)]',
                ].join(' ')
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-4 rounded-xl bg-[var(--accent-soft)] px-3 py-3 text-xs text-[var(--accent)]">
          Continuous APIs on. LinkedIn/Naukri scrape off.
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-[var(--line)] bg-white/80 px-4 py-3 backdrop-blur md:px-6">
          <div className="md:hidden">
            <p className="font-semibold" style={{ fontFamily: 'Fraunces, Georgia, serif' }}>
              ApplyPilot
            </p>
          </div>
          <div className="flex flex-wrap gap-1 overflow-x-auto md:hidden">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  [
                    'rounded-full px-2.5 py-1 text-xs whitespace-nowrap',
                    isActive ? 'bg-[var(--ink)] text-white' : 'bg-[var(--paper)] text-[var(--ink-muted)]',
                  ].join(' ')
                }
              >
                {item.label}
              </NavLink>
            ))}
          </div>
          <span className="hidden rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-medium text-[var(--accent)] sm:inline">
            Semi-auto · approval required
          </span>
        </header>

        <div className="flex min-h-0 flex-1">
          <main className="min-w-0 flex-1 overflow-y-auto px-4 py-6 md:px-8">
            <Outlet />
          </main>
          <SideChat />
        </div>
      </div>
    </div>
  )
}
