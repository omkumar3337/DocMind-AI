import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  FileText,
  Files,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Settings,
  Shield,
  UploadCloud,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '../ui/Button';
import { StatusPill } from '../ui/StatusPill';

interface SidebarItem {
  label: string;
  to: string;
  icon: typeof LayoutDashboard;
}

const workspaceNav: SidebarItem[] = [
  { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard },
  { label: 'Documents', to: '/documents', icon: Files },
  { label: 'Upload', to: '/upload', icon: UploadCloud },
  { label: 'AI Chat', to: '/chat', icon: MessageSquareText },
  { label: 'Usage', to: '/usage', icon: BarChart3 },
  { label: 'Settings', to: '/settings', icon: Settings },
];

const routeTitles: Array<{ prefix: string; title: string }> = [
  { prefix: '/dashboard', title: 'Dashboard' },
  { prefix: '/documents/', title: 'Document Workspace' },
  { prefix: '/documents', title: 'Document Library' },
  { prefix: '/upload', title: 'Upload Documents' },
  { prefix: '/chat', title: 'AI Chat Workspace' },
  { prefix: '/usage', title: 'Usage & Quotas' },
  { prefix: '/settings', title: 'Settings' },
];

const SIDEBAR_STORAGE_KEY = 'documind.sidebar.collapsed';

export function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, profile, signOut } = useAuth();
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const displayName =
    profile?.full_name?.trim() ||
    (typeof user?.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name.trim()
      : '') ||
    user?.email ||
    'Signed-in user';

  const currentTitle =
    routeTitles.find((item) => location.pathname.startsWith(item.prefix))?.title ?? 'Workspace';

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors in restricted browsing contexts
      }
      return next;
    });
  };

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut();
      setMobileDrawerOpen(false);
      navigate('/login', { replace: true });
    } finally {
      setSigningOut(false);
    }
  }

  useEffect(() => {
    setMobileDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileDrawerOpen]);

  const renderNavLinks = (isCollapsed: boolean) => (
    <nav aria-label="Workspace navigation" className="flex flex-col gap-1 px-2.5 py-3">
      {workspaceNav.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            title={isCollapsed ? item.label : undefined}
            className={({ isActive }) =>
              [
                'dm-transition flex items-center gap-3 rounded-lg px-3 py-2 text-sm',
                isCollapsed ? 'justify-center px-2' : '',
                isActive
                  ? 'bg-[#171D25] text-[#F1F5F9] font-medium border border-[#232B36]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#171D25]/60 border border-transparent',
              ]
                .filter(Boolean)
                .join(' ')
            }
          >
            <Icon className="h-4 w-4 shrink-0 text-[#34D399]" />
            {!isCollapsed && <span className="truncate">{item.label}</span>}
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-[#0B0E12] text-[#F1F5F9]">
      {/* Desktop collapsible sidebar */}
      <aside
        className={[
          'dm-transition hidden lg:flex flex-col shrink-0 border-r border-[#232B36] bg-[#12171D]',
          collapsed ? 'w-16' : 'w-60',
        ].join(' ')}
      >
        <div className="flex h-16 items-center justify-between border-b border-[#232B36] px-3">
          <Link
            to="/"
            className={[
              'flex items-center gap-2.5 overflow-hidden text-[#F1F5F9]',
              collapsed ? 'justify-center w-full' : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#34D399]/35 bg-[#171D25] text-[#34D399]">
              <FileText className="h-4 w-4" />
            </span>
            {!collapsed && (
              <span className="truncate text-sm font-semibold tracking-tight">DocuMind AI</span>
            )}
          </Link>
        </div>

        <div className="flex-1 overflow-y-auto">{renderNavLinks(collapsed)}</div>

        <div className="border-t border-[#232B36] p-2.5 flex flex-col gap-1">
          {!collapsed && user && (
            <div className="mb-1 rounded-lg border border-[#232B36] bg-[#171D25]/80 px-3 py-2">
              <p className="truncate text-xs font-medium text-[#F1F5F9]">{displayName}</p>
              {user.email && (
                <p className="truncate text-[11px] text-[#94A3B8]">{user.email}</p>
              )}
            </div>
          )}

          <Link
            to="/"
            title={collapsed ? 'Public Home' : undefined}
            className={[
              'dm-transition flex items-center gap-3 rounded-lg px-3 py-2 text-xs text-[#94A3B8] hover:bg-[#171D25] hover:text-[#F1F5F9]',
              collapsed ? 'justify-center px-2' : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <Home className="h-3.5 w-3.5 shrink-0" />
            {!collapsed && <span>Public Home</span>}
          </Link>
          <Link
            to="/privacy"
            title={collapsed ? 'Privacy Policy' : undefined}
            className={[
              'dm-transition flex items-center gap-3 rounded-lg px-3 py-2 text-xs text-[#94A3B8] hover:bg-[#171D25] hover:text-[#F1F5F9]',
              collapsed ? 'justify-center px-2' : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <Shield className="h-3.5 w-3.5 shrink-0" />
            {!collapsed && <span>Privacy</span>}
          </Link>

          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="mt-1 flex items-center justify-center gap-2 rounded-lg border border-[#232B36] bg-[#171D25] py-1.5 text-xs text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
          >
            {collapsed ? (
              <ChevronRight className="h-3.5 w-3.5" />
            ) : (
              <>
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Collapse</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            aria-hidden="true"
            onClick={() => setMobileDrawerOpen(false)}
            className="fixed inset-0 bg-black/65"
          />
          <aside className="relative z-10 flex w-64 max-w-[80vw] flex-col border-r border-[#232B36] bg-[#12171D]">
            <div className="flex h-16 items-center justify-between border-b border-[#232B36] px-4">
              <Link to="/" className="flex items-center gap-2.5 text-[#F1F5F9]">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#34D399]/35 bg-[#171D25] text-[#34D399]">
                  <FileText className="h-4 w-4" />
                </span>
                <span className="text-sm font-semibold tracking-tight">DocuMind AI</span>
              </Link>
              <button
                type="button"
                aria-label="Close sidebar"
                onClick={() => setMobileDrawerOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#232B36] bg-[#171D25] text-[#94A3B8] hover:text-[#F1F5F9]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{renderNavLinks(false)}</div>
            <div className="border-t border-[#232B36] p-3 flex flex-col gap-2 text-xs text-[#94A3B8]">
              {user && (
                <div className="rounded-lg border border-[#232B36] bg-[#171D25] px-3 py-2">
                  <p className="truncate font-medium text-[#F1F5F9]">{displayName}</p>
                  {user.email && (
                    <p className="truncate text-[11px] text-[#94A3B8]">{user.email}</p>
                  )}
                </div>
              )}
              <Link to="/" className="rounded-lg px-3 py-2 hover:bg-[#171D25] hover:text-[#F1F5F9]">
                Public Home
              </Link>
              <Link
                to="/privacy"
                className="rounded-lg px-3 py-2 hover:bg-[#171D25] hover:text-[#F1F5F9]"
              >
                Privacy Policy
              </Link>
              <Button
                variant="outline"
                size="sm"
                fullWidth
                loading={signingOut}
                onClick={handleSignOut}
                leftIcon={<LogOut className="h-3.5 w-3.5" />}
              >
                Sign out
              </Button>
            </div>
          </aside>
        </div>
      )}

      {/* Main workspace column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[#232B36] bg-[#0B0E12]/90 px-4 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open workspace navigation"
              onClick={() => setMobileDrawerOpen(true)}
              className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#232B36] bg-[#12171D] text-[#94A3B8] hover:text-[#F1F5F9]"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="truncate text-sm font-semibold text-[#F1F5F9] sm:text-base">
              {currentTitle}
            </h1>
            <StatusPill status="ready" label="Authenticated" className="hidden sm:inline-flex" />
          </div>

          <div className="flex items-center gap-2">
            {user && (
              <Link
                to="/settings"
                title={user.email ?? displayName}
                className="hidden md:inline-flex max-w-[190px] items-center gap-1.5 rounded-lg border border-[#232B36] bg-[#12171D] px-2.5 py-1.5 text-xs text-[#F1F5F9] hover:border-[#334155] dm-transition"
              >
                <User className="h-3.5 w-3.5 shrink-0 text-[#34D399]" aria-hidden="true" />
                <span className="truncate">{displayName}</span>
              </Link>
            )}
            <Link to="/upload">
              <Button variant="primary" size="sm" leftIcon={<UploadCloud className="h-3.5 w-3.5" />}>
                Upload
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              loading={signingOut}
              onClick={handleSignOut}
              leftIcon={<LogOut className="h-3.5 w-3.5" />}
            >
              <span className="hidden sm:inline">Sign out</span>
              <span className="sr-only sm:hidden">Sign out</span>
            </Button>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-6xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
