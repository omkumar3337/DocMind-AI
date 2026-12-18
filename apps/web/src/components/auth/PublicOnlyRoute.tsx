import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation, type Location } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';

interface RedirectLocationState {
  from?: Partial<Location>;
}

function resolveSafeRedirect(state: unknown): string {
  const from = (state as RedirectLocationState | null)?.from;
  if (!from?.pathname || typeof from.pathname !== 'string') {
    return '/dashboard';
  }

  if (!from.pathname.startsWith('/') || from.pathname.startsWith('//')) {
    return '/dashboard';
  }

  if (from.pathname === '/login' || from.pathname === '/register') {
    return '/dashboard';
  }

  return `${from.pathname}${from.search ?? ''}${from.hash ?? ''}`;
}

export function PublicOnlyRoute({ children }: { children?: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div
        role="status"
        aria-label="Checking authentication state"
        className="flex min-h-[50vh] items-center justify-center bg-[#0B0E12] px-4 py-12"
      >
        <div className="flex items-center gap-2.5 text-xs font-mono text-[#94A3B8]">
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#34D399] border-t-transparent" />
          <span>Checking session…</span>
        </div>
      </div>
    );
  }

  if (user) {
    return <Navigate to={resolveSafeRedirect(location.state)} replace />;
  }

  return children ? <>{children}</> : <Outlet />;
}
