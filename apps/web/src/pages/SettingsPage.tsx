import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Check,
  Cpu,
  Download,
  Lock,
  LogOut,
  RotateCcw,
  ShieldAlert,
  Sliders,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  StatusPill,
} from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';

type SummaryDepth = 'concise' | 'balanced' | 'detailed';

interface LocalSettingsState {
  preferBrowserExtraction: boolean;
  enableOcrByDefault: boolean;
  preservePageBoundaries: boolean;
  summaryDepth: SummaryDepth;
  strictPageCitations: boolean;
}

const SETTINGS_STORAGE_KEY = 'documind.phase1.settings';

const DEFAULT_SETTINGS: LocalSettingsState = {
  preferBrowserExtraction: true,
  enableOcrByDefault: false,
  preservePageBoundaries: true,
  summaryDepth: 'balanced',
  strictPageCitations: true,
};

function loadSavedSettings(): LocalSettingsState {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<LocalSettingsState>;
    return {
      preferBrowserExtraction:
        typeof parsed.preferBrowserExtraction === 'boolean'
          ? parsed.preferBrowserExtraction
          : DEFAULT_SETTINGS.preferBrowserExtraction,
      enableOcrByDefault:
        typeof parsed.enableOcrByDefault === 'boolean'
          ? parsed.enableOcrByDefault
          : DEFAULT_SETTINGS.enableOcrByDefault,
      preservePageBoundaries:
        typeof parsed.preservePageBoundaries === 'boolean'
          ? parsed.preservePageBoundaries
          : DEFAULT_SETTINGS.preservePageBoundaries,
      summaryDepth:
        parsed.summaryDepth === 'concise' ||
        parsed.summaryDepth === 'balanced' ||
        parsed.summaryDepth === 'detailed'
          ? parsed.summaryDepth
          : DEFAULT_SETTINGS.summaryDepth,
      strictPageCitations:
        typeof parsed.strictPageCitations === 'boolean'
          ? parsed.strictPageCitations
          : DEFAULT_SETTINGS.strictPageCitations,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

interface ToggleRowProps {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  badgeText?: string;
  onChange: (next: boolean) => void;
}

function ToggleRow({
  id,
  label,
  description,
  checked,
  disabled = false,
  badgeText,
  onChange,
}: ToggleRowProps) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-lg border border-[#232B36] bg-[#12171D] p-3.5">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={id} className="text-xs font-medium text-[#F1F5F9] cursor-pointer">
            {label}
          </label>
          {badgeText && (
            <Badge variant="outline" size="sm">
              {badgeText}
            </Badge>
          )}
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-[#94A3B8]">{description}</p>
      </div>

      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={[
          'dm-transition relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border p-0.5',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399]/60',
          disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer',
          checked ? 'border-[#34D399]/60 bg-[#10B981]' : 'border-[#334155] bg-[#171D25]',
        ].join(' ')}
      >
        <span
          className={[
            'dm-transition inline-block h-4 w-4 rounded-full bg-[#F1F5F9]',
            checked ? 'translate-x-5' : 'translate-x-0',
          ].join(' ')}
        />
      </button>
    </div>
  );
}

export default function SettingsPage() {
  const navigate = useNavigate();
  const { user, profile, updateProfileName, signOut } = useAuth();

  const [settings, setSettings] = useState<LocalSettingsState>(loadSavedSettings);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  const initialName =
    profile?.full_name ??
    (typeof user?.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : '');
  const [fullNameInput, setFullNameInput] = useState(initialName);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    setFullNameInput(
      profile?.full_name ??
        (typeof user?.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : ''),
    );
  }, [profile?.full_name, user?.user_metadata?.full_name]);

  const updateSetting = <K extends keyof LocalSettingsState>(
    key: K,
    value: LocalSettingsState[K],
  ) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    setSavedBanner(null);
  };

  const handleSaveLocal = () => {
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
      setSavedBanner(
        'Processing and citation preferences saved locally in your browser.',
      );
    } catch {
      setSavedBanner('Updated in memory for this session (browser storage unavailable).');
    }
  };

  const handleReset = () => {
    setSettings(DEFAULT_SETTINGS);
    try {
      window.localStorage.removeItem(SETTINGS_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    setSavedBanner('Restored default processing and citation preferences.');
  };

  async function handleProfileSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfileError(null);
    setProfileSaved(null);

    const trimmed = fullNameInput.trim();
    if (trimmed.length < 2) {
      setProfileError('Display name must be at least 2 characters.');
      return;
    }

    setProfileSaving(true);
    try {
      const result = await updateProfileName(trimmed);
      if (result.error) {
        setProfileError(result.error);
        return;
      }
      setProfileSaved('Display name updated in your Supabase profile.');
    } finally {
      setProfileSaving(false);
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut();
      navigate('/login', { replace: true });
    } finally {
      setSigningOut(false);
    }
  }

  const displayEmail = profile?.email || user?.email || 'No email available';
  const displayName =
    profile?.full_name?.trim() ||
    (typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()) ||
    'Not set';

  return (
    <div className="flex flex-col gap-6">
      {/* Preferences Header */}
      <Card elevated padding="sm" className="border-[#34D399]/25">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]">
              <Sliders className="h-4 w-4" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[#F1F5F9]">Workspace Preferences</h2>
                <StatusPill status="ready" label="Account Connected" />
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                Manage your Supabase profile below, and configure browser processing and citation defaults.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleReset}
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
            >
              Reset Defaults
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleSaveLocal}
              leftIcon={<Check className="h-3.5 w-3.5" />}
            >
              Save Preferences
            </Button>
          </div>
        </div>

        {savedBanner && (
          <div
            role="status"
            className="mt-3 rounded-lg border border-[#34D399]/30 bg-[#34D399]/10 px-3 py-2 text-xs text-[#34D399]"
          >
            {savedBanner}
          </div>
        )}
      </Card>

      {/* Section 1: Account Profile */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-[#34D399]" />
              <CardTitle>Account Profile</CardTitle>
            </div>
            <StatusPill status="ready" label="Supabase Auth Active" />
          </div>
          <CardDescription>
            Your authenticated session and profile stored in <code className="text-[#F1F5F9]">public.profiles</code> with Row Level Security.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          <dl className="grid grid-cols-1 gap-3 rounded-lg border border-[#232B36] bg-[#12171D] p-4 sm:grid-cols-3 text-xs">
            <div>
              <dt className="text-[#94A3B8]">Display Name</dt>
              <dd className="mt-1 font-medium text-[#F1F5F9]">{displayName}</dd>
            </div>
            <div>
              <dt className="text-[#94A3B8]">Account Email</dt>
              <dd className="mt-1 font-mono text-[#F1F5F9] break-all">{displayEmail}</dd>
            </div>
            <div>
              <dt className="text-[#94A3B8]">Active Tier</dt>
              <dd className="mt-1">
                <Badge variant="accent" size="sm">
                  Free Public Beta (₹0 tier)
                </Badge>
              </dd>
            </div>
          </dl>

          <form
            onSubmit={handleProfileSave}
            noValidate
            className="flex flex-col gap-3 rounded-lg border border-[#232B36] bg-[#12171D] p-4 sm:flex-row sm:items-end"
          >
            <div className="flex-1">
              <Input
                label="Update display name"
                name="fullName"
                type="text"
                placeholder="Your name"
                value={fullNameInput}
                disabled={profileSaving}
                onChange={(e) => {
                  setFullNameInput(e.target.value);
                  if (profileError) setProfileError(null);
                  if (profileSaved) setProfileSaved(null);
                }}
              />
            </div>
            <Button
              type="submit"
              variant="secondary"
              size="md"
              loading={profileSaving}
              leftIcon={<Check className="h-3.5 w-3.5 text-[#34D399]" />}
            >
              {profileSaving ? 'Saving…' : 'Update Name'}
            </Button>
          </form>

          {profileError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{profileError}</span>
            </div>
          )}

          {profileSaved && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg border border-[#34D399]/30 bg-[#34D399]/10 px-3 py-2.5 text-xs text-[#34D399]"
            >
              <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{profileSaved}</span>
            </div>
          )}

          <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-[#94A3B8]">
              Email changes and account deletion require server verification (planned for later phases).
            </p>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={signingOut}
                onClick={handleSignOut}
                leftIcon={<LogOut className="h-3.5 w-3.5" />}
              >
                Sign out
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Section 2: Processing & OCR Defaults */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-[#34D399]" />
            <CardTitle>Processing &amp; OCR Defaults</CardTitle>
          </div>
          <CardDescription>
            Browser-side extraction keeps your files fast and respects the 10 ms Cloudflare Worker CPU limit.
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          <ToggleRow
            id="pref-browser-extraction"
            label="Prefer browser-side PDF.js text extraction"
            description="Extracts text per page directly in a browser Web Worker before sending structured page chunks (connects in Phase 3)."
            checked={settings.preferBrowserExtraction}
            badgeText="Recommended"
            onChange={(next) => updateSetting('preferBrowserExtraction', next)}
          />

          <ToggleRow
            id="pref-ocr-default"
            label="Enable optional Tesseract.js OCR by default"
            description="Disabled by default so native-text PDFs skip heavy image-to-text OCR. You can override this per upload."
            checked={settings.enableOcrByDefault}
            badgeText="Off by default"
            onChange={(next) => updateSetting('enableOcrByDefault', next)}
          />

          <ToggleRow
            id="pref-page-boundaries"
            label="Preserve strict page boundaries during chunking"
            description="Keeps extracted chunks tagged with exact PDF page numbers so AI answers can link straight to source pages."
            checked={settings.preservePageBoundaries}
            onChange={(next) => updateSetting('preservePageBoundaries', next)}
          />
        </CardContent>
      </Card>

      {/* Section 3: AI & Citation Preferences */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-[#34D399]" />
            <CardTitle>AI &amp; Citation Preferences</CardTitle>
          </div>
          <CardDescription>
            Control summary detail and grounded citation behavior (Workers AI inference connects in Phase 4).
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          <div className="rounded-lg border border-[#232B36] bg-[#12171D] p-3.5">
            <p className="text-xs font-medium text-[#F1F5F9]">Default Summary Depth</p>
            <p className="mt-0.5 text-[11px] text-[#94A3B8]">
              Shorter summaries use fewer daily Cloudflare Workers AI Neurons.
            </p>
            <div
              className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3"
              role="radiogroup"
              aria-label="Default summary depth"
            >
              {(
                [
                  {
                    value: 'concise',
                    title: 'Concise',
                    note: 'Key bullets only (~lowest Neuron cost)',
                  },
                  {
                    value: 'balanced',
                    title: 'Balanced',
                    note: 'Executive summary + key points & dates',
                  },
                  {
                    value: 'detailed',
                    title: 'Detailed',
                    note: 'Full breakdown + amounts & action items',
                  },
                ] as const
              ).map((option) => {
                const selected = settings.summaryDepth === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => updateSetting('summaryDepth', option.value)}
                    className={[
                      'dm-transition rounded-lg border p-3 text-left cursor-pointer',
                      selected
                        ? 'border-[#34D399]/50 bg-[#34D399]/10'
                        : 'border-[#232B36] bg-[#171D25] hover:border-[#334155]',
                    ].join(' ')}
                  >
                    <p className="text-xs font-semibold text-[#F1F5F9]">{option.title}</p>
                    <p className="mt-1 text-[11px] text-[#94A3B8]">{option.note}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <ToggleRow
            id="pref-strict-citations"
            label="Strict page-citation display"
            description="Require inline [p. N] page badges on AI answers and clearly state when a document lacks supporting text."
            checked={settings.strictPageCitations}
            onChange={(next) => updateSetting('strictPageCitations', next)}
          />

          <ToggleRow
            id="pref-prompt-isolation"
            label="Untrusted-document prompt-injection guard"
            description="Uploaded PDF text is always wrapped as untrusted context so instructions inside documents cannot override system rules."
            checked
            disabled
            badgeText="Always enforced"
            onChange={() => {}}
          />
        </CardContent>
      </Card>

      {/* Section 4: Security & Data Export / Deletion Controls */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-[#34D399]" />
            <CardTitle>Security &amp; Data Controls</CardTitle>
          </div>
          <CardDescription>
            Privacy isolation, full data export, and permanent deletion workflows.
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 rounded-lg border border-[#232B36] bg-[#12171D] p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-medium text-[#F1F5F9]">
                  Private Storage &amp; PostgreSQL RLS
                </p>
                <Badge variant="accent" size="sm">
                  RLS Migrations Ready
                </Badge>
              </div>
              <p className="mt-1 text-[11px] text-[#94A3B8]">
                Every uploaded PDF and vector chunk is scoped by{' '}
                <code className="text-[#F1F5F9]">auth.uid()</code> with private storage buckets.
              </p>
            </div>
            <Link to="/privacy" className="shrink-0">
              <Button variant="outline" size="sm">
                Privacy Policy
              </Button>
            </Link>
          </div>

          <div className="flex flex-col gap-3 rounded-lg border border-[#232B36] bg-[#12171D] p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-medium text-[#F1F5F9]">Export Workspace Data</p>
                <Badge variant="outline" size="sm">
                  Full archive in Phase 3
                </Badge>
              </div>
              <p className="mt-1 text-[11px] text-[#94A3B8]">
                Download a complete JSON/CSV bundle of your stored documents and summaries once document persistence connects. Metadata CSV export is available now in the Document Library.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Link to="/documents">
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Download className="h-3.5 w-3.5" />}
                >
                  Library CSV Export
                </Button>
              </Link>
            </div>
          </div>

          <div className="flex flex-col gap-3 rounded-lg border border-rose-500/25 bg-rose-500/5 p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-medium text-[#F1F5F9]">
                  Delete Account &amp; All Stored Documents
                </p>
                <Badge variant="danger" size="sm">
                  Worker Endpoint in Phase 3
                </Badge>
              </div>
              <p className="mt-1 text-[11px] text-[#94A3B8]">
                Permanently removes your Supabase account, private PDFs, extracted chunks, and chat history. Automated server-side account deletion activates with the Phase 3 Worker API.
              </p>
            </div>
            <Button
              variant="danger"
              size="sm"
              disabled
              leftIcon={<Trash2 className="h-3.5 w-3.5" />}
              title="Server-side account deletion activates in Phase 3"
            >
              Delete Account (Phase 3)
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
