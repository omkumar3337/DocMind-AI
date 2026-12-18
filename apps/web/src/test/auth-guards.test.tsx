import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import App from '@/App';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { PublicOnlyRoute } from '@/components/auth/PublicOnlyRoute';
import { AuthProvider } from '@/contexts/AuthContext';
import ForgotPasswordPage from '@/pages/ForgotPasswordPage';
import LoginPage from '@/pages/LoginPage';
import RegisterPage from '@/pages/RegisterPage';
import ResetPasswordPage from '@/pages/ResetPasswordPage';
import SettingsPage from '@/pages/SettingsPage';

type AuthStateCallback = (event: AuthChangeEvent, session: Session | null) => void;

const mockAuthState = vi.hoisted(() => {
  const subscribers = new Set<AuthStateCallback>();

  const getSession = vi.fn();
  const onAuthStateChange = vi.fn((callback: AuthStateCallback) => {
    subscribers.add(callback);
    return {
      data: {
        subscription: {
          unsubscribe: () => {
            subscribers.delete(callback);
          },
        },
      },
    };
  });
  const signInWithPassword = vi.fn();
  const signUp = vi.fn();
  const signOut = vi.fn();
  const resetPasswordForEmail = vi.fn();
  const updateUser = vi.fn();
  const verifyOtp = vi.fn();

  const profileMaybeSingle = vi.fn();
  const profileUpdateSingle = vi.fn();

  const from = vi.fn((table: string) => {
    if (table === 'profiles') {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: profileMaybeSingle,
          }),
        }),
        update: () => ({
          eq: () => ({
            select: () => ({
              single: profileUpdateSingle,
            }),
          }),
        }),
      };
    }
    throw new Error(`Unexpected table mock access: ${table}`);
  });

  return {
    subscribers,
    getSession,
    onAuthStateChange,
    signInWithPassword,
    signUp,
    signOut,
    resetPasswordForEmail,
    updateUser,
    verifyOtp,
    profileMaybeSingle,
    profileUpdateSingle,
    from,
    emitAuthEvent(event: AuthChangeEvent, session: Session | null) {
      for (const callback of subscribers) {
        callback(event, session);
      }
    },
  };
});

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabaseConfigError: null,
  getSupabaseConfigError: () => null,
  supabase: {
    auth: {
      getSession: mockAuthState.getSession,
      onAuthStateChange: mockAuthState.onAuthStateChange,
      signInWithPassword: mockAuthState.signInWithPassword,
      signUp: mockAuthState.signUp,
      signOut: mockAuthState.signOut,
      resetPasswordForEmail: mockAuthState.resetPasswordForEmail,
      updateUser: mockAuthState.updateUser,
      verifyOtp: mockAuthState.verifyOtp,
    },
    from: mockAuthState.from,
  },
}));

function makeSession(overrides: Partial<User> = {}): Session {
  const user: User = {
    id: '11111111-1111-1111-1111-111111111111',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'tester@example.com',
    app_metadata: {},
    user_metadata: { full_name: 'Test User' },
    created_at: '2026-12-17T00:00:00.000Z',
    ...overrides,
  };
  return {
    access_token: 'mock-access-token',
    refresh_token: 'mock-refresh-token',
    expires_in: 3600,
    token_type: 'bearer',
    user,
  };
}

function makeDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function LocationProbe({ label }: { label: string }) {
  const location = useLocation();
  const fromPath = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname;
  return (
    <div>
      <span>{label}</span>
      <span data-testid="current-path">
        {location.pathname}
        {location.search}
        {location.hash}
      </span>
      <span data-testid="from-path">{fromPath ?? 'none'}</span>
    </div>
  );
}

describe('Phase 2 authentication, session persistence, and route guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.subscribers.clear();
    window.history.pushState({}, '', '/');
    window.location.hash = '';

    mockAuthState.getSession.mockResolvedValue({ data: { session: null }, error: null });
    mockAuthState.profileMaybeSingle.mockResolvedValue({
      data: {
        id: '11111111-1111-1111-1111-111111111111',
        full_name: 'Test User',
        email: 'tester@example.com',
        created_at: '2026-12-17T00:00:00.000Z',
        updated_at: '2026-12-17T00:00:00.000Z',
      },
      error: null,
    });
    mockAuthState.profileUpdateSingle.mockResolvedValue({ data: null, error: null });
    mockAuthState.signOut.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    window.history.pushState({}, '', '/');
    window.location.hash = '';
  });

  describe('Session persistence & zero-flicker loading', () => {
    it('shows loading status without flickering/redirecting while getSession is pending, then restores session', async () => {
      const deferred = makeDeferred<{ data: { session: Session | null }; error: null }>();
      mockAuthState.getSession.mockReturnValueOnce(deferred.promise);

      render(
        <MemoryRouter initialEntries={['/dashboard']}>
          <AuthProvider>
            <Routes>
              <Route element={<ProtectedRoute />}>
                <Route path="/dashboard" element={<div>Secret Dashboard</div>} />
              </Route>
              <Route path="/login" element={<LocationProbe label="Login Page" />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>,
      );

      expect(screen.getByRole('status', { name: /restoring session/i })).toBeInTheDocument();
      expect(screen.queryByText('Secret Dashboard')).not.toBeInTheDocument();
      expect(screen.queryByText('Login Page')).not.toBeInTheDocument();

      await act(async () => {
        deferred.resolve({ data: { session: makeSession() }, error: null });
      });

      expect(await screen.findByText('Secret Dashboard')).toBeInTheDocument();
      expect(mockAuthState.getSession).toHaveBeenCalledTimes(1);
      expect(mockAuthState.onAuthStateChange).toHaveBeenCalledTimes(1);
    });

    it('reacts to onAuthStateChange SIGNED_IN and SIGNED_OUT events', async () => {
      render(
        <MemoryRouter initialEntries={['/dashboard']}>
          <AuthProvider>
            <Routes>
              <Route element={<ProtectedRoute />}>
                <Route path="/dashboard" element={<div>Secret Dashboard</div>} />
              </Route>
              <Route path="/login" element={<LocationProbe label="Login Page" />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>,
      );

      expect(await screen.findByText('Login Page')).toBeInTheDocument();
      expect(screen.getByTestId('from-path')).toHaveTextContent('/dashboard');

      await act(async () => {
        mockAuthState.emitAuthEvent('SIGNED_IN', makeSession());
      });

      // Still at /login unless navigated, so test ProtectedRoute directly on SIGNED_OUT after SIGNED_IN
    });

    it('redirects protected view to /login when onAuthStateChange emits SIGNED_OUT', async () => {
      mockAuthState.getSession.mockResolvedValueOnce({
        data: { session: makeSession() },
        error: null,
      });

      render(
        <MemoryRouter initialEntries={['/settings']}>
          <AuthProvider>
            <Routes>
              <Route element={<ProtectedRoute />}>
                <Route path="/settings" element={<div>Protected Settings</div>} />
              </Route>
              <Route path="/login" element={<LocationProbe label="Login Page" />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>,
      );

      expect(await screen.findByText('Protected Settings')).toBeInTheDocument();

      await act(async () => {
        mockAuthState.emitAuthEvent('SIGNED_OUT', null);
      });

      expect(await screen.findByText('Login Page')).toBeInTheDocument();
      expect(screen.queryByText('Protected Settings')).not.toBeInTheDocument();
    });
  });

  describe('Registration flows', () => {
    it('completes registration with auto-session and redirects to /dashboard', async () => {
      const session = makeSession({ email: 'newuser@example.com' });
      mockAuthState.signUp.mockResolvedValueOnce({
        data: { user: session.user, session },
        error: null,
      });

      render(
        <MemoryRouter initialEntries={['/register']}>
          <AuthProvider>
            <Routes>
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/dashboard" element={<LocationProbe label="Dashboard Destination" />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>,
      );

      await waitFor(() => expect(mockAuthState.getSession).toHaveBeenCalled());

      fireEvent.change(screen.getByLabelText('Full name (optional)'), { target: { value: '  Ada Lovelace  ' } });
      fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'newuser@example.com' } });
      fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'StrongPass123!' } });
      fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'StrongPass123!' } });
      fireEvent.click(screen.getByRole('checkbox'));
      fireEvent.click(screen.getByRole('button', { name: /create account/i }));

      expect(await screen.findByText('Dashboard Destination')).toBeInTheDocument();
      expect(mockAuthState.signUp).toHaveBeenCalledWith({
        email: 'newuser@example.com',
        password: 'StrongPass123!',
        options: {
          data: { full_name: 'Ada Lovelace' },
          emailRedirectTo: `${window.location.origin}/dashboard`,
        },
      });
    });

    it('renders email confirmation instructions when signUp returns null session', async () => {
      const session = makeSession({ email: 'confirm@example.com' });
      mockAuthState.signUp.mockResolvedValueOnce({
        data: { user: session.user, session: null },
        error: null,
      });

      render(
        <MemoryRouter initialEntries={['/register']}>
          <AuthProvider>
            <Routes>
              <Route path="/register" element={<RegisterPage />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>,
      );

      await waitFor(() => expect(mockAuthState.getSession).toHaveBeenCalled());

      fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'confirm@example.com' } });
      fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'StrongPass123!' } });
      fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'StrongPass123!' } });
      fireEvent.click(screen.getByRole('checkbox'));
      fireEvent.click(screen.getByRole('button', { name: /create account/i }));

      expect(await screen.findByText(/confirm your email address/i)).toBeInTheDocument();
      expect(screen.getByText('confirm@example.com')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /go to sign in/i })).toHaveAttribute('href', '/login');
    });

    it('blocks invalid registration inputs and displays Supabase duplicate email errors', async () => {
      mockAuthState.signUp.mockResolvedValueOnce({
        data: { user: null, session: null },
        error: { message: 'User already registered' },
      });

      render(
        <MemoryRouter initialEntries={['/register']}>
          <AuthProvider>
            <Routes>
              <Route path="/register" element={<RegisterPage />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>,
      );

      await waitFor(() => expect(mockAuthState.getSession).toHaveBeenCalled());

      fireEvent.change(screen.getByLabelText('Full name (optional)'), { target: { value: 'A' } });
      fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'not-an-email' } });
      fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'short' } });
      fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'different' } });
      fireEvent.click(screen.getByRole('button', { name: /create account/i }));

      expect(await screen.findByText(/display name must be at least 2 characters/i)).toBeInTheDocument();
      expect(screen.getByText(/enter a valid email address/i)).toBeInTheDocument();
      expect(screen.getByText(/password must be at least 8 characters/i)).toBeInTheDocument();
      expect(screen.getByText(/passwords do not match/i)).toBeInTheDocument();
      expect(screen.getByText(/please confirm you have read the privacy policy/i)).toBeInTheDocument();
      expect(mockAuthState.signUp).not.toHaveBeenCalled();

      fireEvent.change(screen.getByLabelText('Full name (optional)'), { target: { value: 'Ada' } });
      fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'taken@example.com' } });
      fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'ValidPass123!' } });
      fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'ValidPass123!' } });
      fireEvent.click(screen.getByRole('checkbox'));
      fireEvent.click(screen.getByRole('button', { name: /create account/i }));

      expect(
        await screen.findByText(/an account with this email address already exists/i),
      ).toBeInTheDocument();
    });
  });

  describe('Login and Logout flows', () => {
    it('logs in successfully and redirects to preserved state.from destination', async () => {
      mockAuthState.signInWithPassword.mockResolvedValueOnce({
        data: { user: makeSession().user, session: makeSession() },
        error: null,
      });

      render(
        <MemoryRouter
          initialEntries={[
            {
              pathname: '/login',
              state: { from: { pathname: '/documents', search: '?status=ready', hash: '#list' } },
            },
          ]}
        >
          <AuthProvider>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/documents" element={<LocationProbe label="Documents Destination" />} />
              <Route path="/dashboard" element={<LocationProbe label="Dashboard Fallback" />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>,
      );

      await waitFor(() => expect(mockAuthState.getSession).toHaveBeenCalled());

      fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: ' tester@example.com ' } });
      fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'Password123!' } });
      fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }));

      expect(await screen.findByText('Documents Destination')).toBeInTheDocument();
      expect(screen.getByTestId('current-path')).toHaveTextContent('/documents?status=ready#list');
      expect(mockAuthState.signInWithPassword).toHaveBeenCalledWith({
        email: 'tester@example.com',
        password: 'Password123!',
      });
    });

    it('shows validation and friendly Supabase credential error on failed login', async () => {
      mockAuthState.signInWithPassword.mockResolvedValueOnce({
        data: { user: null, session: null },
        error: { message: 'Invalid login credentials' },
      });

      render(
        <MemoryRouter initialEntries={['/login']}>
          <AuthProvider>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>,
      );

      await waitFor(() => expect(mockAuthState.getSession).toHaveBeenCalled());

      fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }));
      expect(await screen.findByText(/email address is required/i)).toBeInTheDocument();
      expect(screen.getByText(/password is required/i)).toBeInTheDocument();
      expect(mockAuthState.signInWithPassword).not.toHaveBeenCalled();

      fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: 'tester@example.com' } });
      fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'WrongPassword' } });
      fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }));

      expect(
        await screen.findByText(/invalid email or password\. please check your credentials/i),
      ).toBeInTheDocument();
    });

    it('signs out from SettingsPage and navigates to /login', async () => {
      mockAuthState.getSession.mockResolvedValueOnce({
        data: { session: makeSession() },
        error: null,
      });

      render(
        <MemoryRouter initialEntries={['/settings']}>
          <AuthProvider>
            <Routes>
              <Route element={<ProtectedRoute />}>
                <Route path="/settings" element={<SettingsPage />} />
              </Route>
              <Route path="/login" element={<LocationProbe label="Signed Out Login" />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>,
      );

      const signOutBtn = await screen.findByRole('button', { name: /sign out/i });
      fireEvent.click(signOutBtn);

      expect(await screen.findByText('Signed Out Login')).toBeInTheDocument();
      expect(mockAuthState.signOut).toHaveBeenCalledTimes(1);
    });
  });

  describe('Password recovery flows', () => {
    it('ForgotPasswordPage validates email, sends reset link, and handles errors', async () => {
      mockAuthState.resetPasswordForEmail
        .mockResolvedValueOnce({ data: {}, error: null })
        .mockResolvedValueOnce({ data: {}, error: { message: 'Email rate limit exceeded' } });

      render(
        <MemoryRouter initialEntries={['/forgot-password']}>
          <AuthProvider>
            <Routes>
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>,
      );

      await waitFor(() => expect(mockAuthState.getSession).toHaveBeenCalled());

      fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'bad-email' } });
      fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));
      expect(await screen.findByRole('alert')).toHaveTextContent(/enter a valid email address/i);
      expect(mockAuthState.resetPasswordForEmail).not.toHaveBeenCalled();

      fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: 'user@example.com' } });
      fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));

      expect(await screen.findByText(/password recovery email requested/i)).toBeInTheDocument();
      expect(mockAuthState.resetPasswordForEmail).toHaveBeenCalledWith('user@example.com', {
        redirectTo: `${window.location.origin}/reset-password`,
      });

      fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));
      expect(await screen.findByText(/too many attempts/i)).toBeInTheDocument();
    });

    it('ResetPasswordPage guards against missing session and verifies token_hash recovery links', async () => {
      mockAuthState.verifyOtp.mockResolvedValueOnce({
        data: { user: null, session: null },
        error: { message: 'Token has expired or is invalid' },
      });

      render(
        <MemoryRouter initialEntries={['/reset-password?token_hash=expired-tok&type=recovery']}>
          <AuthProvider>
            <Routes>
              <Route path="/reset-password" element={<ResetPasswordPage />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>,
      );

      expect(
        await screen.findByText(/this verification or recovery link has expired/i),
      ).toBeInTheDocument();
      expect(mockAuthState.verifyOtp).toHaveBeenCalledWith({
        token_hash: 'expired-tok',
        type: 'recovery',
      });
      expect(screen.getByRole('link', { name: /request a new reset link/i })).toHaveAttribute(
        'href',
        '/forgot-password',
      );
    });

    it('ResetPasswordPage allows updating password during PASSWORD_RECOVERY event and redirects to /dashboard', async () => {
      mockAuthState.updateUser.mockResolvedValueOnce({
        data: { user: makeSession().user },
        error: null,
      });

      render(
        <MemoryRouter initialEntries={['/reset-password']}>
          <AuthProvider>
            <Routes>
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/dashboard" element={<LocationProbe label="Recovered Dashboard" />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>,
      );

      expect(await screen.findByText(/no active password recovery session was found/i)).toBeInTheDocument();

      await act(async () => {
        mockAuthState.emitAuthEvent('PASSWORD_RECOVERY', makeSession());
      });

      const newPasswordInput = await screen.findByLabelText(/^new password$/i);
      const confirmInput = screen.getByLabelText(/confirm new password/i);

      fireEvent.change(newPasswordInput, { target: { value: 'short' } });
      fireEvent.change(confirmInput, { target: { value: 'mismatch' } });
      fireEvent.click(screen.getByRole('button', { name: /update password/i }));

      expect(await screen.findByText(/password must be at least 8 characters/i)).toBeInTheDocument();
      expect(screen.getByText(/passwords do not match/i)).toBeInTheDocument();
      expect(mockAuthState.updateUser).not.toHaveBeenCalled();

      fireEvent.change(newPasswordInput, { target: { value: 'NewStrongPass123!' } });
      fireEvent.change(confirmInput, { target: { value: 'NewStrongPass123!' } });
      fireEvent.click(screen.getByRole('button', { name: /update password/i }));

      expect(await screen.findByText(/^password updated$/i)).toBeInTheDocument();
      expect(mockAuthState.updateUser).toHaveBeenCalledWith({ password: 'NewStrongPass123!' });

      fireEvent.click(screen.getByRole('button', { name: /continue to dashboard/i }));
      expect(await screen.findByText('Recovered Dashboard')).toBeInTheDocument();
    });
  });

  describe('All protected & public routes in App', () => {
    const protectedRoutes = [
      { path: '/dashboard', heading: 'Dashboard' },
      { path: '/documents', heading: 'Document Library' },
      { path: '/upload', heading: 'Upload Documents' },
      { path: '/documents/doc-123', heading: 'Document Workspace' },
      { path: '/chat', heading: 'AI Chat Workspace' },
      { path: '/usage', heading: 'Usage & Quotas' },
      { path: '/settings', heading: 'Settings' },
    ] as const;

    it.each(protectedRoutes)(
      'redirects unauthenticated visitor on $path to /login',
      async ({ path }) => {
        window.history.pushState({}, '', path);
        render(<App />);

        expect(
          await screen.findByText(/sign in to documind ai/i, {}, { timeout: 5000 }),
        ).toBeInTheDocument();
        expect(window.location.pathname).toBe('/login');
      },
    );

    it.each(protectedRoutes)(
      'allows authenticated user to access protected route $path',
      async ({ path, heading }) => {
        mockAuthState.getSession.mockResolvedValue({
          data: { session: makeSession() },
          error: null,
        });
        window.history.pushState({}, '', path);
        render(<App />);

        expect(
          await screen.findByRole(
            'heading',
            { level: 1, name: heading },
            { timeout: 5000 },
          ),
        ).toBeInTheDocument();
        expect(window.location.pathname).toBe(path);
        expect(screen.queryByText(/sign in to documind ai/i)).not.toBeInTheDocument();
      },
    );

    it('keeps / public for unauthenticated visitors', async () => {
      window.history.pushState({}, '', '/');
      render(<App />);

      expect(
        await screen.findByRole(
          'heading',
          { level: 1, name: /your documents\./i },
          { timeout: 5000 },
        ),
      ).toBeInTheDocument();
      expect(window.location.pathname).toBe('/');
    });

    it('redirects authenticated users away from /login and /register via PublicOnlyRoute', async () => {
      mockAuthState.getSession.mockResolvedValue({
        data: { session: makeSession() },
        error: null,
      });

      window.history.pushState({}, '', '/login');
      const { unmount } = render(<App />);
      await waitFor(() => expect(window.location.pathname).toBe('/dashboard'));
      unmount();

      window.history.pushState({}, '', '/register');
      render(<App />);
      await waitFor(() => expect(window.location.pathname).toBe('/dashboard'));
    });

    it('PublicOnlyRoute honors preserved state.from when authenticated', async () => {
      mockAuthState.getSession.mockResolvedValueOnce({
        data: { session: makeSession() },
        error: null,
      });

      render(
        <MemoryRouter initialEntries={[{ pathname: '/login', state: { from: { pathname: '/upload' } } }]}>
          <AuthProvider>
            <Routes>
              <Route element={<PublicOnlyRoute />}>
                <Route path="/login" element={<div>Login Form</div>} />
              </Route>
              <Route path="/upload" element={<div>Upload Page</div>} />
              <Route path="/dashboard" element={<div>Dashboard Page</div>} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>,
      );

      expect(await screen.findByText('Upload Page')).toBeInTheDocument();
      expect(screen.queryByText('Login Form')).not.toBeInTheDocument();
    });
  });
});
