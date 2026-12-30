import './App.css'
import { Menu, X } from 'lucide-react'
import { lazy, Suspense, useRef, useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import Navbar from './components/ui/Navbar'
import Sidebar from './components/ui/Sidebar'
import Breadcrumbs from './components/ui/Breadcrumbs'
import OfflineIndicator from './components/OfflineIndicator'
import { ThemeProvider } from './contexts/ThemeContext'
import ErrorBoundary from './components/ErrorBoundary'
import { QueryProvider } from './lib/queryClient'
import { ToastProvider } from './components/shared/Toast'
import { ConfirmationDialogProvider } from './components/shared/ConfirmationDialog'
import { isAuthenticated } from './services/authService'
import { AppProvider } from './contexts/AppContext'
import { FeatureFlagProvider } from './contexts/FeatureFlagContext'
import { RealtimeProvider } from './contexts/RealtimeContext'

// Loading component
const LoadingFallback = () => (
  <div className="flex items-center justify-center h-screen">
    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-amber-600"></div>
  </div>
);

// Lazy load pages for code splitting
// Auth pages (loaded immediately as they're entry points)
import LoginPage from './pages/access/LoginPage'
import ForgotPasswordPage from './pages/access/ForgotPasswordPage'
import ResetPasswordPage from './pages/access/ResetPasswordPage'
import OAuthCallbackPage from './pages/access/OAuthCallbackPage'

// Core pages (lazy loaded)
const HomePage = lazy(() => import('./pages/HomePage'));

// Settings pages
const SettingsPage = lazy(() => import('./pages/settings'));
const OrganizationPage = lazy(() => import('./pages/settings/OrganizationPage'));
const EmailSettingsPage = lazy(() => import('./pages/settings/EmailSettingsPage'));
const KeysTokenPage = lazy(() => import('./pages/settings/KeysTokenPage'));
const LogsPage = lazy(() => import('./pages/settings/LogsPage'));
const ConnectivityPage = lazy(() => import('./pages/settings/ConnectivityPage'));
const DriftDetectionPage = lazy(() => import('./pages/settings/DriftDetectionPage'));
const AIWorkspace = lazy(() => import('./features/copilot/AIWorkspace'));
const TicketingPage = lazy(() => import('./pages/settings/TicketingPage'));
const CloudAccountsPage = lazy(() => import('./pages/settings/CloudAccountsPage'));
const RemoteAccessPage = lazy(() => import('./pages/settings/RemoteAccessPage'));

// Access Control pages
const AccessControlPage = lazy(() => import('./pages/access/AccessControlPage'));

// Profile pages
const ProfilePage = lazy(() => import('./pages/profile/ProfilePage'));
const ProfileSettingsPage = lazy(() => import('./pages/profile/ProfileSettingsPage'));

// App Management pages
const AppManagementPage = lazy(() => import('./pages/apps/AppManagementPage'));
const InstalledAppsPage = lazy(() => import('./pages/apps/InstalledAppsPage'));
const AppDetailPage = lazy(() => import('./pages/apps/AppDetailPage'));
// Generic host that loads ANY enabled app's client bundle + pages dynamically
const AppPageHost = lazy(() => import('./pages/apps/AppPageHost'));
// Generic, manifest-driven Configuration Canvas authoring surface for ANY app
const AppConfigTypePage = lazy(() => import('./pages/apps/AppConfigTypePage'));
// Generic, manifest-driven Pipeline surface: every configuration across every
// configuration type for ANY app, in one place.
const AppPipelinePage = lazy(() => import('./pages/apps/AppPipelinePage'));

// Sandbox pages (developer sandboxes for the Veltrix CLI dev loop)
const SandboxesPage = lazy(() => import('./pages/sandboxes/SandboxesPage'));
const AssurancePage = lazy(() => import('./pages/sandboxes/AssurancePage'));
const SandboxDetailPage = lazy(() => import('./pages/sandboxes/SandboxDetailPage'));

// Pipeline pages
const PipelineDashboard = lazy(() => import('./pages/pipeline/PipelineDashboard'));
const EnvironmentMatrix = lazy(() => import('./pages/pipeline/EnvironmentMatrix'));
const DriftOverview = lazy(() => import('./pages/pipeline/DriftOverview'));

// Environments management (Tag + ownership + deployment policy)
const EnvironmentsPage = lazy(() => import('./pages/environments/EnvironmentsPage'));

// Reports pages
const ReportsPage = lazy(() => import('./pages/reports'));
const SecurityOverviewPage = lazy(() => import('./pages/reports/SecurityOverview/index'));
const CompliancePage = lazy(() => import('./pages/reports/Compliance/index'));
const AuditLogsPage = lazy(() => import('./pages/reports/AuditLogs/index'));
const UserActivityPage = lazy(() => import('./pages/reports/UserActivity/index'));
const ResourceUsagePage = lazy(() => import('./pages/reports/ResourceUsage/index'));

// Layout component for authenticated pages with sidebar
const AuthenticatedLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const drawer = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const desktop = window.matchMedia?.('(min-width: 768px)')
    const close = () => drawer.current?.close()
    desktop?.addEventListener('change', close)
    return () => desktop?.removeEventListener('change', close)
  }, [])
  return (
    <div className="flex h-dvh bg-surface text-content-primary">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-surface-raised focus:px-4 focus:py-3 focus:shadow-lg">
        Skip to content
      </a>
      <div className="hidden md:flex"><Sidebar /></div>
      <dialog
        ref={drawer}
        aria-label="Navigation"
        className="m-0 h-dvh max-h-none bg-gray-800 p-0 backdrop:bg-black/50"
        onClick={event => {
          if (event.target === event.currentTarget || (event.target as Element).closest('a')) drawer.current?.close()
        }}
      >
        <div className="flex">
          <Sidebar />
          <button aria-label="Close navigation" className="self-start p-3 text-white" onClick={() => drawer.current?.close()}>
            <X size={20} />
          </button>
        </div>
      </dialog>
      <div className="flex-1 flex flex-col overflow-hidden">
        <div className="flex shrink-0 items-center bg-slate-800 dark:bg-slate-900">
          <button aria-label="Open navigation" aria-haspopup="dialog" onClick={() => drawer.current?.showModal()}
            className="ml-1 p-3 text-white md:hidden">
            <Menu size={22} />
          </button>
          <div className="min-w-0 flex-1"><Navbar /></div>
        </div>
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-6">
          <div className="w-full">
            <Breadcrumbs />
            <Suspense fallback={<LoadingFallback />}>
              {children}
            </Suspense>
          </div>
        </main>
      </div>
    </div>
  );
};

function App() {
  return (
    <ErrorBoundary>
      <QueryProvider>
        <ToastProvider>
          <ConfirmationDialogProvider>
            <ThemeProvider>
              <BrowserRouter>
              <FeatureFlagProvider>
              <AppProvider>
              <RealtimeProvider>
            <div className="min-h-screen bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100">
            <OfflineIndicator />
          {/* Unauthenticated routes */}
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/oauth/callback" element={<OAuthCallbackPage />} />

            {/* Authenticated routes with sidebar layout */}
            <Route path="/" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <HomePage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="/reports" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <ReportsPage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            }>
              <Route path="security-overview" element={<SecurityOverviewPage />} />
              <Route path="compliance" element={<CompliancePage />} />
              <Route path="audit-logs" element={<AuditLogsPage />} />
              <Route path="user-activity" element={<UserActivityPage />} />
              <Route path="resource-usage" element={<ResourceUsagePage />} />
            </Route>

            <Route path="/settings" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <SettingsPage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="/settings/connectivity" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <ConnectivityPage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="/settings/ai-agents" element={<Navigate to="/settings/ai?tab=agents" replace />} />
            <Route path="/settings/ai" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <AIWorkspace />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="/settings/ticketing" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <TicketingPage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="/settings/cloud-accounts" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <CloudAccountsPage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="/settings/remote-access" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <RemoteAccessPage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            {/* /settings/users and /settings/roles are superseded by the Access Control
                tabs (see /access-control) - kept as redirects in case of stale bookmarks/links. */}
            <Route path="/settings/users" element={<Navigate to="/access-control" replace />} />
            <Route path="/settings/roles" element={<Navigate to="/access-control" replace />} />

            <Route path="/settings/organization" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <OrganizationPage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="/settings/email" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <EmailSettingsPage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="/settings/keys-token" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <KeysTokenPage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="/settings/logs" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <LogsPage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="/settings/drift-detection" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <DriftDetectionPage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            {/* HomePage links to /logs ("View all activity") - alias to the real page
                so that link works without HomePage needing to know the settings nesting. */}
            <Route path="/logs" element={<Navigate to="/settings/logs" replace />} />

            <Route path="/access-control" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <AccessControlPage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            {/* Marketplace catalog (full list of installable apps/tools). */}
            <Route path="/marketplace" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <AppManagementPage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            {/* "Apps" destination (sidebar) - the roster of apps installed for
                this organization, distinct from the Marketplace catalog at
                /marketplace. Bare /apps only - /apps/:appId (below) is a
                specific installed app's own pages. */}
            <Route path="/apps" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <InstalledAppsPage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            {/* Legacy path - redirect stale /installed-apps bookmarks to /apps. */}
            <Route path="/installed-apps" element={<Navigate to="/apps" replace />} />

            {/* Bare /apps/:appId is the manifest-driven overview for any installed app.
                Its sub-pages (/apps/:appId/<page.path>) are handled by the generic
                AppPageHost route below, which mounts the app's own client bundle. */}
            <Route path="/apps/:appId" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <AppDetailPage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            {/* Generic Configuration Canvas authoring surface for ANY app's
                configuration type. Placed BEFORE the /apps/:appId/* AppPageHost
                route so it matches first; both live in the same auth-protected
                layout. Nothing app-specific — it reads the app's canvas.yaml. */}
            <Route path="/apps/:appId/config/:configTypeId" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <AppConfigTypePage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            {/* Generic Pipeline surface for ANY app: every configuration across every
                configuration type, in one place, with all pipeline actions wired.
                Placed alongside the config-type route, BEFORE the /apps/:appId/*
                AppPageHost wildcard route so it matches first. Nothing app-specific —
                it reads app.configurationTypes and configurationCanvasApi.getAll. */}
            <Route path="/apps/:appId/pipeline" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <AppPipelinePage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            {/* Generic app page host: any enabled marketplace app's sub-pages are
                served from its client bundle (/api/apps/:appId/client.mjs) and matched
                against its manifest-declared pages. The static splunk-enterprise route
                above outranks this parametric one, so the legacy page is unaffected,
                and bare /apps/:appId still resolves to the AppDetailPage overview. */}
            <Route path="/apps/:appId/*" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <AppPageHost />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="/sandboxes" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <SandboxesPage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="/sandboxes/assurance" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <AssurancePage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="/sandboxes/:id" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <SandboxDetailPage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="/environments" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <EnvironmentsPage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="/pipeline" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <PipelineDashboard />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="/pipeline/environments" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <EnvironmentMatrix />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="/pipeline/drift" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <DriftOverview />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="/profile" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <ProfilePage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="/profile/settings" element={
              isAuthenticated() ? (
                <AuthenticatedLayout>
                  <ProfileSettingsPage />
                </AuthenticatedLayout>
              ) : (
                <Navigate to="/login" />
              )
            } />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </div>
              </RealtimeProvider>
              </AppProvider>
              </FeatureFlagProvider>
            </BrowserRouter>
          </ThemeProvider>
          </ConfirmationDialogProvider>
        </ToastProvider>
      </QueryProvider>
    </ErrorBoundary>
  )
}

export default App
