import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2, Eye, EyeOff, Info, Lock } from 'lucide-react';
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
import { mapAuthError, useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';

interface ResetErrors {
  password?: string;
  confirmPassword?: string;
}

export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    session,
    loading: authLoading,
    isRecoveryMode,
    isConfigured,
    configError,
    updatePassword,
  } = useAuth();

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errors, setErrors] = useState<ResetErrors>({});
  const [authError, setAuthError] = useState<string | null>(null);
  const [verifyingLink, setVerifyingLink] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [updatedSuccess, setUpdatedSuccess] = useState(false);

  useEffect(() => {
    const urlError = searchParams.get('error_description') ?? searchParams.get('error');
    if (urlError) {
      setAuthError(mapAuthError(urlError, 'The password recovery link is invalid or expired.'));
      return;
    }

    const tokenHash = searchParams.get('token_hash');
    const type = searchParams.get('type');
    if (!supabase || !tokenHash || type !== 'recovery' || session) {
      return;
    }

    let active = true;
    setVerifyingLink(true);
    supabase.auth
      .verifyOtp({ token_hash: tokenHash, type: 'recovery' })
      .then(({ error }) => {
        if (!active) return;
        if (error) {
          setAuthError(mapAuthError(error, 'Unable to verify recovery link.'));
        }
      })
      .finally(() => {
        if (active) {
          setVerifyingLink(false);
        }
      });

    return () => {
      active = false;
    };
  }, [searchParams, session]);

  function validate(): ResetErrors {
    const nextErrors: ResetErrors = {};
    if (!password) {
      nextErrors.password = 'New password is required.';
    } else if (password.length < 8) {
      nextErrors.password = 'Password must be at least 8 characters.';
    }

    if (!confirmPassword) {
      nextErrors.confirmPassword = 'Please confirm your new password.';
    } else if (confirmPassword !== password) {
      nextErrors.confirmPassword = 'Passwords do not match.';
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
      const result = await updatePassword(password);
      if (result.error) {
        setAuthError(result.error);
        return;
      }
      setUpdatedSuccess(true);
      setPassword('');
      setConfirmPassword('');
    } finally {
      setSubmitting(false);
    }
  }

  const canResetPassword = Boolean(session || isRecoveryMode);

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
                  'Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in apps/web/.env.local to complete password resets.'}
              </p>
            </div>
          </div>
        </div>
      )}

      <Card elevated padding="lg">
        <CardHeader>
          <CardTitle className="text-xl">Set a new password</CardTitle>
          <CardDescription>
            Choose a strong password (minimum 8 characters) for your DocuMind AI account.
          </CardDescription>
        </CardHeader>

        <CardContent>
          {authLoading || verifyingLink ? (
            <div
              role="status"
              className="flex items-center justify-center gap-2.5 py-8 text-xs font-mono text-[#94A3B8]"
            >
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#34D399] border-t-transparent" />
              <span>Verifying recovery session…</span>
            </div>
          ) : updatedSuccess ? (
            <div
              role="status"
              className="space-y-4 rounded-xl border border-[#34D399]/35 bg-[#34D399]/10 p-4 text-xs leading-relaxed text-[#F1F5F9]"
            >
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#34D399]" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#34D399]">Password updated</p>
                  <p className="text-[#94A3B8]">
                    Your password has been changed successfully. You can continue straight into
                    your workspace.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="primary"
                size="md"
                fullWidth
                onClick={() => navigate('/dashboard', { replace: true })}
              >
                Continue to Dashboard
              </Button>
            </div>
          ) : !canResetPassword ? (
            <div className="space-y-4">
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-3 text-xs leading-relaxed text-amber-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                <span>
                  {authError ??
                    'No active password recovery session was found. Open the recovery link from your email or request a new reset link.'}
                </span>
              </div>
              <Link to="/forgot-password">
                <Button variant="primary" size="md" fullWidth>
                  Request a new reset link
                </Button>
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <Input
                label="New password"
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
                    aria-label={showPassword ? 'Hide new password' : 'Show new password'}
                    aria-pressed={showPassword}
                    className="dm-transition rounded p-1 text-[#94A3B8] hover:text-[#F1F5F9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399]/60 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                }
                required
              />

              <Input
                label="Confirm new password"
                type={showConfirmPassword ? 'text' : 'password'}
                name="confirmPassword"
                autoComplete="new-password"
                placeholder="Re-enter your new password"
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
                {submitting ? 'Updating password…' : 'Update password'}
              </Button>
            </form>
          )}
        </CardContent>

        <CardFooter className="flex items-center justify-between text-xs text-[#94A3B8]">
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 font-medium text-[#34D399] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to sign in
          </Link>
          <Link to="/forgot-password" className="hover:text-[#F1F5F9]">
            Request reset
          </Link>
        </CardFooter>
      </Card>
    </div>
  );
}
