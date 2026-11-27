import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { ApplicationWorkspacePage } from './pages/ApplicationWorkspacePage'
import { ApplicationsPage } from './pages/ApplicationsPage'
import { DashboardPage } from './pages/DashboardPage'
import { JobDetailPage } from './pages/JobDetailPage'
import { JobsPage } from './pages/JobsPage'
import { LocalAgentPage } from './pages/LocalAgentPage'
import { PortalPage } from './pages/PortalPage'
import { ProfilePage } from './pages/ProfilePage'
import { ResumeStudioPage } from './pages/ResumeStudioPage'
import { SettingsPage } from './pages/SettingsPage'

const queryClient = new QueryClient()

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<DashboardPage />} />
            <Route path="jobs" element={<JobsPage />} />
            <Route path="jobs/:jobId" element={<JobDetailPage />} />
            <Route path="agent" element={<LocalAgentPage />} />
            <Route path="portal" element={<PortalPage />} />
            <Route path="applications" element={<ApplicationsPage />} />
            <Route path="applications/:applicationId" element={<ApplicationWorkspacePage />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="resume-studio" element={<ResumeStudioPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
