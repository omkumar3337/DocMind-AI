import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';

function AuthLoadingScreen({ label = 'Restoring session…' }: { label?: string }) {
  return (
    <div
      role="status"
      aria-label={label}
      className="flex min-h-screen items-center justify-center bg-[#0B0E12] px-4 py-12"
    >
      <div className="flex items-center gap-2.5 text-xs font-mono text-[#94A3B8]">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#34D399] border-t-transparent" />
        <span>{label}</span>
      </div>
    </div>
  );
}

export function ProtectedRoute({ children }: { children?: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <AuthLoadingScreen />;
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return children ? <>{children}</> : <Outlet />;
}
