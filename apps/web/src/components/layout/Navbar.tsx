import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { FileText, LayoutDashboard, LogOut, Menu, User, X } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '../ui/Button';
import { StatusPill } from '../ui/StatusPill';

const publicNavLinks = [
  { label: 'Dashboard', to: '/dashboard' },
  { label: 'Documents', to: '/documents' },
  { label: 'Privacy', to: '/privacy' },
  { label: 'Terms', to: '/terms' },
];

export function Navbar() {
  const navigate = useNavigate();
  const { user, profile, loading, signOut } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const displayName =
    profile?.full_name?.trim() ||
    (typeof user?.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name.trim()
      : '') ||
    user?.email ||
    'Signed in';

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut();
      setMobileOpen(false);
      navigate('/login');
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <header className="sticky top-0 z-40 border-b border-[#232B36] bg-[#0B0E12]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="flex items-center gap-2.5 text-[#F1F5F9] hover:opacity-90 dm-transition"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#34D399]/35 bg-[#171D25] text-[#34D399]">
              <FileText className="h-4 w-4" />
            </span>
            <span className="text-sm font-semibold tracking-tight">DocuMind AI</span>
          </Link>
          <StatusPill status="preview" label="Free Beta" className="hidden sm:inline-flex" />
        </div>

        <nav aria-label="Primary" className="hidden md:flex items-center gap-1">
          {publicNavLinks.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                [
                  'dm-transition rounded-lg px-3 py-1.5 text-sm',
                  isActive
                    ? 'bg-[#171D25] text-[#F1F5F9] font-medium'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#12171D]',
                ].join(' ')
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="hidden md:flex items-center gap-2">
          {loading ? (
            <span className="text-xs font-mono text-[#64748B] px-2">Checking session…</span>
          ) : user ? (
            <>
              <span
                title={user.email ?? displayName}
                className="inline-flex max-w-[180px] items-center gap-1.5 rounded-lg border border-[#232B36] bg-[#12171D] px-2.5 py-1.5 text-xs text-[#F1F5F9]"
              >
                <User className="h-3.5 w-3.5 shrink-0 text-[#34D399]" aria-hidden="true" />
                <span className="truncate">{displayName}</span>
              </span>
              <Link to="/dashboard">
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<LayoutDashboard className="h-3.5 w-3.5 text-[#34D399]" />}
                >
                  Dashboard
                </Button>
              </Link>
              <Button
                variant="ghost"
                size="sm"
                loading={signingOut}
                onClick={handleSignOut}
                leftIcon={<LogOut className="h-3.5 w-3.5" />}
              >
                Sign out
              </Button>
            </>
          ) : (
            <>
              <Link to="/login">
                <Button variant="ghost" size="sm">
                  Sign in
                </Button>
              </Link>
              <Link to="/register">
                <Button variant="primary" size="sm">
                  Get started
                </Button>
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((prev) => !prev)}
          className="md:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#232B36] bg-[#12171D] text-[#94A3B8] hover:text-[#F1F5F9]"
        >
          {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-[#232B36] bg-[#12171D] px-4 py-4">
          <nav aria-label="Mobile" className="flex flex-col gap-1">
            {publicNavLinks.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  [
                    'rounded-lg px-3 py-2 text-sm',
                    isActive
                      ? 'bg-[#171D25] text-[#F1F5F9] font-medium'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#171D25]/60',
                  ].join(' ')
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="mt-4 pt-4 border-t border-[#232B36] flex flex-col gap-2">
            {user ? (
              <>
                <div className="flex items-center gap-2 rounded-lg border border-[#232B36] bg-[#171D25] px-3 py-2 text-xs text-[#F1F5F9]">
                  <User className="h-3.5 w-3.5 shrink-0 text-[#34D399]" aria-hidden="true" />
                  <span className="truncate">{user.email ?? displayName}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Link
                    to="/dashboard"
                    className="flex-1"
                    onClick={() => setMobileOpen(false)}
                  >
                    <Button variant="primary" size="sm" fullWidth>
                      Dashboard
                    </Button>
                  </Link>
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1"
                    loading={signingOut}
                    onClick={handleSignOut}
                    leftIcon={<LogOut className="h-3.5 w-3.5" />}
                  >
                    Sign out
                  </Button>
                </div>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Link to="/login" className="flex-1" onClick={() => setMobileOpen(false)}>
                  <Button variant="outline" size="sm" fullWidth>
                    Sign in
                  </Button>
                </Link>
                <Link to="/register" className="flex-1" onClick={() => setMobileOpen(false)}>
                  <Button variant="primary" size="sm" fullWidth>
                    Get started
                  </Button>
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
