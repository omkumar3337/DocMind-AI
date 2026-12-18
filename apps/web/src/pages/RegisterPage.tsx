import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Info, Lock, Mail, User } from 'lucide-react';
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

interface RegisterErrors {
  fullName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  acceptPolicies?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function RegisterPage() {
  const navigate = useNavigate();
  const { signUp, isConfigured, configError } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptPolicies, setAcceptPolicies] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errors, setErrors] = useState<RegisterErrors>({});
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);

  function validate(): RegisterErrors {
    const nextErrors: RegisterErrors = {};
    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim();

    if (trimmedName && trimmedName.length < 2) {
      nextErrors.fullName = 'Display name must be at least 2 characters if provided.';
    }

    if (!trimmedEmail) {
      nextErrors.email = 'Email address is required.';
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      nextErrors.email = 'Enter a valid email address (for example, name@domain.com).';
    }

    if (!password) {
      nextErrors.password = 'Password is required.';
    } else if (password.length < 8) {
      nextErrors.password = 'Password must be at least 8 characters.';
    }

    if (!confirmPassword) {
      nextErrors.confirmPassword = 'Please confirm your password.';
    } else if (confirmPassword !== password) {
      nextErrors.confirmPassword = 'Passwords do not match.';
    }

    if (!acceptPolicies) {
      nextErrors.acceptPolicies = 'Please confirm you have read the Privacy Policy and Terms.';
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
      const result = await signUp({
        email: email.trim(),
        password,
        fullName: fullName.trim() || undefined,
      });

      if (result.error) {
        setAuthError(result.error);
        return;
      }

      if (result.requiresEmailConfirmation) {
        setConfirmationEmail(email.trim());
        return;
      }

      navigate('/dashboard', { replace: true });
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
                  'Copy .env.example to apps/web/.env.local and add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable account registration.'}
              </p>
            </div>
          </div>
        </div>
      )}

      <Card elevated padding="lg">
        <CardHeader>
          <CardTitle className="text-xl">Create your Free Beta account</CardTitle>
          <CardDescription>
            Set up an account for private document storage, page-cited Q&amp;A, and JSON exports.
          </CardDescription>
        </CardHeader>

        <CardContent>
          {confirmationEmail ? (
            <div
              role="status"
              className="space-y-4 rounded-xl border border-[#34D399]/35 bg-[#34D399]/10 p-4 text-xs leading-relaxed text-[#F1F5F9]"
            >
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#34D399]" aria-hidden="true" />
                <div className="space-y-1.5">
                  <p className="text-sm font-semibold text-[#34D399]">Confirm your email address</p>
                  <p className="text-[#94A3B8]">
                    We sent a confirmation link to{' '}
                    <span className="font-mono text-[#F1F5F9]">{confirmationEmail}</span>. Open
                    that link to activate your account and enter the workspace.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Link to="/login" className="flex-1">
                  <Button variant="primary" size="md" fullWidth>
                    Go to sign in
                  </Button>
                </Link>
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  onClick={() => setConfirmationEmail(null)}
                >
                  Use another email
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <Input
                label="Full name (optional)"
                type="text"
                name="fullName"
                autoComplete="name"
                placeholder="Your name"
                value={fullName}
                disabled={submitting}
                onChange={(e) => {
                  setFullName(e.target.value);
                  if (errors.fullName) setErrors((prev) => ({ ...prev, fullName: undefined }));
                  if (authError) setAuthError(null);
                }}
                error={errors.fullName}
                leftIcon={<User className="h-4 w-4" />}
              />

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

              <Input
                label="Password"
                type={showPassword ? 'text' : 'password'}
                name="password"
                autoComplete="new-password"
                placeholder="Minimum 8 characters"
                helperText="Use at least 8 characters."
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

              <Input
                label="Confirm password"
                type={showConfirmPassword ? 'text' : 'password'}
                name="confirmPassword"
                autoComplete="new-password"
                placeholder="Re-enter your password"
                value={confirmPassword}
                disabled={submitting}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (errors.confirmPassword) {
                    setErrors((prev) => ({ ...prev, confirmPassword: undefined }));
                  }
                  if (authError) setAuthError(null);
                }}
                error={errors.confirmPassword}
                leftIcon={<Lock className="h-4 w-4" />}
                rightElement={
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={
                      showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                    }
                    aria-pressed={showConfirmPassword}
                    className="dm-transition rounded p-1 text-[#94A3B8] hover:text-[#F1F5F9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399]/60 cursor-pointer"
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                }
                required
              />

              <div className="space-y-1">
                <label className="flex items-start gap-2.5 text-xs leading-relaxed text-[#94A3B8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptPolicies}
                    disabled={submitting}
                    onChange={(e) => {
                      setAcceptPolicies(e.target.checked);
                      if (errors.acceptPolicies) {
                        setErrors((prev) => ({ ...prev, acceptPolicies: undefined }));
                      }
                      if (authError) setAuthError(null);
                    }}
                    aria-invalid={Boolean(errors.acceptPolicies)}
                    className="mt-0.5 h-4 w-4 rounded border-[#232B36] bg-[#12171D] accent-[#10B981] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399]/60"
                  />
                  <span>
                    I understand this is a Free Public Beta without compliance certifications and
                    agree to the{' '}
                    <Link to="/terms" className="text-[#34D399] underline">
                      Terms of Use
                    </Link>{' '}
                    and{' '}
                    <Link to="/privacy" className="text-[#34D399] underline">
                      Privacy Policy
                    </Link>
                    .
                  </span>
                </label>
                {errors.acceptPolicies && (
                  <p className="text-xs text-rose-400">{errors.acceptPolicies}</p>
                )}
              </div>

              {Object.keys(errors).length > 0 && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-300"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Please correct the highlighted fields above.</span>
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
                {submitting ? 'Creating account…' : 'Create account'}
              </Button>
            </form>
          )}
        </CardContent>

        <CardFooter className="flex-col items-stretch gap-2 text-center text-xs text-[#94A3B8]">
          <p>
            Already have an account?{' '}
            <Link to="/login" className="font-medium text-[#34D399] hover:underline">
              Sign in
            </Link>
          </p>
          <p>
            Need a reset link instead?{' '}
            <Link to="/forgot-password" className="text-[#F1F5F9] underline hover:text-[#34D399]">
              Reset password
            </Link>
          </p>
        </CardFooter>
      </Card>
    </div>
  );
}
