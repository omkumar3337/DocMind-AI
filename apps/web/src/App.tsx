import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { PublicOnlyRoute } from '@/components/auth/PublicOnlyRoute';
import { AppShell } from '@/components/layout/AppShell';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { AuthProvider } from '@/contexts/AuthContext';

const LandingPage = lazy(() => import('@/pages/LandingPage'));
const LoginPage = lazy(() => import('@/pages/LoginPage'));
const RegisterPage = lazy(() => import('@/pages/RegisterPage'));
const ForgotPasswordPage = lazy(() => import('@/pages/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('@/pages/ResetPasswordPage'));
const PrivacyPage = lazy(() => import('@/pages/PrivacyPage'));
const TermsPage = lazy(() => import('@/pages/TermsPage'));

const DashboardPage = lazy(() => import('@/pages/DashboardPage'));
const DocumentsPage = lazy(() => import('@/pages/DocumentsPage'));
const UploadPage = lazy(() => import('@/pages/UploadPage'));
const DocumentWorkspacePage = lazy(() => import('@/pages/DocumentWorkspacePage'));
const ChatWorkspacePage = lazy(() => import('@/pages/ChatWorkspacePage'));
const UsagePage = lazy(() => import('@/pages/UsagePage'));
const SettingsPage = lazy(() => import('@/pages/SettingsPage'));

const NotFoundPage = lazy(() => import('@/pages/NotFoundPage'));

function RouteLoader() {
  return (
    <div
      role="status"
      aria-label="Loading view"
      className="flex min-h-[40vh] items-center justify-center bg-[#0B0E12] px-4 py-12"
    >
      <div className="flex items-center gap-2.5 text-xs font-mono text-[#94A3B8]">
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#34D399] border-t-transparent" />
        <span>Loading workspace…</span>
      </div>
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Suspense fallback={<RouteLoader />}>
          <Routes>
            <Route element={<PublicLayout />}>
              <Route path="/" element={<LandingPage />} />
              <Route element={<PublicOnlyRoute />}>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<RegisterPage />} />
              </Route>
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/terms" element={<TermsPage />} />
            </Route>

            <Route element={<ProtectedRoute />}>
              <Route element={<AppShell />}>
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/documents" element={<DocumentsPage />} />
                <Route path="/upload" element={<UploadPage />} />
                <Route path="/documents/:id" element={<DocumentWorkspacePage />} />
                <Route path="/chat" element={<ChatWorkspacePage />} />
                <Route path="/usage" element={<UsagePage />} />
                <Route path="/settings" element={<SettingsPage />} />
              </Route>
            </Route>

            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
