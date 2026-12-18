import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, type Location } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, Info, Lock, Mail } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Input,
  StatusPill,
} from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';

interface LoginErrors {
  email?: string;
  password?: string;
}

interface RedirectState {
  from?: Partial<Location>;
  message?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { signIn, isConfigured, configError } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<LoginErrors>({});
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const locationState = location.state as RedirectState | null;
  const redirectPath =
    locationState?.from?.pathname &&
    locationState.from.pathname.startsWith('/') &&
    !locationState.from.pathname.startsWith('//')
      ? `${locationState.from.pathname}${locationState.from.search ?? ''}${locationState.from.hash ?? ''}`
      : '/dashboard';

  function validate(): LoginErrors {
    const nextErrors: LoginErrors = {};
    const trimmedEmail = email.trim();

    if (!trimmedEmail) {
      nextErrors.email = 'Email address is required.';
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      nextErrors.email = 'Enter a valid email address (for example, name@domain.com).';
    }

    if (!password) {
      nextErrors.password = 'Password is required.';
    }

    return nextErrors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError(null);

    const nextErrors = validate();
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    setSubmitting(true);
    try {
      const result = await signIn(email, password);
      if (result.error) {
        setAuthError(result.error);
        return;
      }
      navigate(redirectPath, { replace: true });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-5 px-4 py-12 sm:py-16">
      {!isConfigured && (
        <div
          role="note"
          className="rounded-xl border border-amber-500/30 bg-[#12171D] p-4 text-xs leading-relaxed text-[#94A3B8]"
        >
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[#F1F5F9]">Supabase Auth Not Configured</span>
                <StatusPill status="processing" label="Setup Required" />
              </div>
              <p>
                {configError ??
                  'Copy .env.example to apps/web/.env.local and add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable live sign-in.'}
              </p>
            </div>
          </div>
        </div>
      )}

      {locationState?.message && (
        <div
          role="status"
          className="rounded-xl border border-[#34D399]/30 bg-[#34D399]/10 px-4 py-3 text-xs text-[#F1F5F9]"
        >
          {locationState.message}
        </div>
      )}

      <Card elevated padding="lg">
        <CardHeader>
          <CardTitle className="text-xl">Sign in to DocuMind AI</CardTitle>
          <CardDescription>
            Access your private PDF library, citations, and structured exports.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <Input
              label="Email address"
              type="email"
              name="email"
              autoComplete="email"
              placeholder="you@domain.com"
              value={email}
              disabled={submitting}
              onChange={(e) => {
                setEmail(e.target.value);
                if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
                if (authError) setAuthError(null);
              }}
              error={errors.email}
              leftIcon={<Mail className="h-4 w-4" />}
              required
            />

            <div className="space-y-1.5">
              <Input
                label="Password"
                type={showPassword ? 'text' : 'password'}
                name="password"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                disabled={submitting}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
                  if (authError) setAuthError(null);
                }}
                error={errors.password}
                leftIcon={<Lock className="h-4 w-4" />}
                rightElement={
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    className="dm-transition rounded p-1 text-[#94A3B8] hover:text-[#F1F5F9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399]/60 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                }
                required
              />
              <div className="flex justify-end">
                <Link
                  to="/forgot-password"
                  className="text-xs font-medium text-[#34D399] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399]/60 rounded"
                >
                  Forgot password?
                </Link>
              </div>
            </div>

            {Object.keys(errors).length > 0 && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-300"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Please fix the highlighted fields before submitting.</span>
              </div>
            )}

            {authError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-300"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{authError}</span>
              </div>
            )}

            <Button
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              loading={submitting}
              disabled={!isConfigured || submitting}
            >
              {submitting ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
        </CardContent>

        <CardFooter className="flex-col items-stretch gap-3 text-center text-xs text-[#94A3B8]">
          <p>
            Don&apos;t have an account?{' '}
            <Link to="/register" className="font-medium text-[#34D399] hover:underline">
              Create an account
            </Link>
          </p>
          <p className="text-[11px]">
            By continuing, you acknowledge our{' '}
            <Link to="/terms" className="text-[#F1F5F9] underline hover:text-[#34D399]">
              Terms of Use
            </Link>{' '}
            and{' '}
            <Link to="/privacy" className="text-[#F1F5F9] underline hover:text-[#34D399]">
              Privacy Policy
            </Link>
            .
          </p>
        </CardFooter>
      </Card>
    </div>
  );
}
