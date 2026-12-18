import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2, Info, Mail } from 'lucide-react';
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

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ForgotPasswordPage() {
  const { requestPasswordReset, isConfigured, configError } = useAuth();

  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | undefined>(undefined);
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sentToEmail, setSentToEmail] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError(null);
    const trimmedEmail = email.trim();

    if (!trimmedEmail) {
      setEmailError('Email address is required.');
      setSentToEmail(null);
      return;
    }

    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setEmailError('Enter a valid email address (for example, name@domain.com).');
      setSentToEmail(null);
      return;
    }

    setEmailError(undefined);
    setSubmitting(true);
    try {
      const result = await requestPasswordReset(trimmedEmail);
      if (result.error) {
        setAuthError(result.error);
        setSentToEmail(null);
        return;
      }
      setSentToEmail(trimmedEmail);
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
                  'Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in apps/web/.env.local to send password reset emails.'}
              </p>
            </div>
          </div>
        </div>
      )}

      <Card elevated padding="lg">
        <CardHeader>
          <CardTitle className="text-xl">Reset your password</CardTitle>
          <CardDescription>
            Enter the email address associated with your account to receive a secure password
            recovery link.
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
                if (emailError) setEmailError(undefined);
                if (authError) setAuthError(null);
                if (sentToEmail) setSentToEmail(null);
              }}
              error={emailError}
              leftIcon={<Mail className="h-4 w-4" />}
              required
            />

            {(emailError || authError) && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-300"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{authError ?? emailError}</span>
              </div>
            )}

            {sentToEmail && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-lg border border-[#34D399]/35 bg-[#34D399]/10 px-3 py-2.5 text-xs leading-relaxed text-[#F1F5F9]"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#34D399]" aria-hidden="true" />
                <div>
                  <p className="font-medium text-[#34D399]">Password recovery email requested.</p>
                  <p className="mt-0.5 text-[#94A3B8]">
                    If an account exists for <span className="font-mono text-[#F1F5F9]">{sentToEmail}</span>,
                    check your inbox and follow the link to{' '}
                    <code className="text-[#F1F5F9]">/reset-password</code>.
                  </p>
                </div>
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
              {submitting ? 'Sending reset link…' : 'Send reset link'}
            </Button>
          </form>
        </CardContent>

        <CardFooter className="flex-col items-stretch gap-3 text-xs text-[#94A3B8]">
          <div className="flex items-center justify-between">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 font-medium text-[#34D399] hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to sign in
            </Link>
            <Link to="/register" className="font-medium text-[#F1F5F9] hover:text-[#34D399]">
              Create account
            </Link>
          </div>
          <p className="text-center text-[11px]">
            Review our{' '}
            <Link to="/privacy" className="text-[#F1F5F9] underline hover:text-[#34D399]">
              Privacy Policy
            </Link>{' '}
            and{' '}
            <Link to="/terms" className="text-[#F1F5F9] underline hover:text-[#34D399]">
              Terms of Use
            </Link>
            .
          </p>
        </CardFooter>
      </Card>
    </div>
  );
}
