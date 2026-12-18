import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  Clock,
  Cpu,
  Files,
  HardDrive,
  Loader2,
  PauseCircle,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  StatusPill,
} from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';
import { getUserDocumentUsage } from '@/lib/documents-service';
import {
  FREE_BETA_LIMITS,
  MAX_DOCUMENTS_PER_USER,
  MAX_USER_STORAGE_BYTES,
  type DocumentUsageSummary,
} from '@/types/documents';

const DAILY_NEURONS_LIMIT = 10_000;
const SUPABASE_POOL_BYTES = 1024 * 1024 * 1024; // 1 GB Supabase Free Storage pool
const DAILY_FAILURE_SOFT_CAP = 20;

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getBarColorClass(ratio: number, isFailureMetric: boolean): string {
  if (isFailureMetric) {
    return ratio > 0 ? 'bg-rose-400' : 'bg-[#34D399]';
  }
  if (ratio >= 1) return 'bg-rose-400';
  if (ratio >= 0.75) return 'bg-amber-400';
  return 'bg-[#34D399]';
}

interface QuotaMeterCardData {
  id: 'documents' | 'ai-neurons' | 'storage' | 'failures';
  label: string;
  usedDisplay: string;
  limitDisplay: string;
  remainingDisplay: string;
  ariaValueNow: number;
  ariaValueMax: number;
  ratio: number;
  resetPeriodLabel: string;
  description: string;
}

export default function UsagePage() {
  const { user } = useAuth();
  const [usage, setUsage] = useState<DocumentUsageSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadUsage = useCallback(async () => {
    if (!user?.id) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadError(null);
    try {
      const summary = await getUserDocumentUsage(user.id, FREE_BETA_LIMITS);
      setUsage(summary);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load usage and quota data.';
      setLoadError(message);
    } finally {
      setIsLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadUsage();
  }, [loadUsage]);

  const docCount = usage?.documentCount ?? 0;
  const totalSizeBytes = usage?.totalSizeBytes ?? 0;
  const aiNeuronsUsed24h = usage?.aiNeuronsUsed24h ?? 0;
  const failures24h = usage?.usageTelemetry24h.processing_failure ?? 0;
  const errorDocsCount = usage?.statusCounts.error ?? 0;
  const totalFailureCount = Math.max(failures24h, errorDocsCount);

  const maxDocs = usage?.limits.maxDocumentsPerUser ?? MAX_DOCUMENTS_PER_USER;
  const maxStorageBytes = usage?.limits.maxUserStorageBytes ?? MAX_USER_STORAGE_BYTES;

  const docRatio = maxDocs > 0 ? Math.min(1, docCount / maxDocs) : 0;
  const storageRatio = maxStorageBytes > 0 ? Math.min(1, totalSizeBytes / maxStorageBytes) : 0;
  const neuronRatio = Math.min(1, aiNeuronsUsed24h / DAILY_NEURONS_LIMIT);

  const isLimitReached =
    docCount >= maxDocs ||
    totalSizeBytes >= maxStorageBytes ||
    aiNeuronsUsed24h >= DAILY_NEURONS_LIMIT;
  const isApproachingLimit =
    !isLimitReached && (docRatio >= 0.75 || storageRatio >= 0.75 || neuronRatio >= 0.75);

  const meters: QuotaMeterCardData[] = useMemo(() => {
    const remainingDocs = Math.max(0, maxDocs - docCount);
    const remainingBytes = Math.max(0, maxStorageBytes - totalSizeBytes);
    const remainingNeurons = Math.max(0, DAILY_NEURONS_LIMIT - aiNeuronsUsed24h);
    const failureRatio = Math.min(1, totalFailureCount / DAILY_FAILURE_SOFT_CAP);

    return [
      {
        id: 'documents',
        label: 'Documents Stored',
        usedDisplay: docCount.toLocaleString(),
        limitDisplay: `${maxDocs.toLocaleString()} docs`,
        remainingDisplay: `${remainingDocs.toLocaleString()} remaining`,
        ariaValueNow: docCount,
        ariaValueMax: maxDocs,
        ratio: docRatio,
        resetPeriodLabel: 'Free Beta user cap',
        description: `Enforced by Free Beta guardrails (max ${maxDocs} PDFs per user). Delete unused documents to free slots.`,
      },
      {
        id: 'ai-neurons',
        label: 'AI Requests & Neurons (Daily)',
        usedDisplay: aiNeuronsUsed24h.toLocaleString(),
        limitDisplay: `${DAILY_NEURONS_LIMIT.toLocaleString()} Neurons`,
        remainingDisplay: `${remainingNeurons.toLocaleString()} remaining`,
        ariaValueNow: aiNeuronsUsed24h,
        ariaValueMax: DAILY_NEURONS_LIMIT,
        ratio: neuronRatio,
        resetPeriodLabel: 'Resets daily at 00:00 UTC',
        description:
          'Cloudflare Workers AI Free tier allocation tracked across chat, summarization, extraction, and embeddings.',
      },
      {
        id: 'storage',
        label: 'User Storage Used',
        usedDisplay: formatBytes(totalSizeBytes),
        limitDisplay: formatBytes(maxStorageBytes),
        remainingDisplay: `${formatBytes(remainingBytes)} remaining`,
        ariaValueNow: totalSizeBytes,
        ariaValueMax: maxStorageBytes,
        ratio: storageRatio,
        resetPeriodLabel: `Within ${formatBytes(SUPABASE_POOL_BYTES)} Supabase Free pool`,
        description: `Private PDF storage against your ${formatBytes(maxStorageBytes)} Free Beta user quota (1 GB shared project pool).`,
      },
      {
        id: 'failures',
        label: 'Processing Failures (24h)',
        usedDisplay: totalFailureCount.toLocaleString(),
        limitDisplay: `${DAILY_FAILURE_SOFT_CAP} events`,
        remainingDisplay: `${errorDocsCount} failed doc${errorDocsCount === 1 ? '' : 's'}`,
        ariaValueNow: totalFailureCount,
        ariaValueMax: DAILY_FAILURE_SOFT_CAP,
        ratio: failureRatio,
        resetPeriodLabel: 'Tracked in usage_records',
        description:
          'Counts PDF.js extraction, optional OCR, or storage upload errors recorded in the last 24 hours.',
      },
    ];
  }, [
    aiNeuronsUsed24h,
    docCount,
    docRatio,
    errorDocsCount,
    maxDocs,
    maxStorageBytes,
    neuronRatio,
    storageRatio,
    totalFailureCount,
    totalSizeBytes,
  ]);

  return (
    <div className="flex flex-col gap-6">
      {/* Free-Beta Policy Notice */}
      <Card
        elevated
        padding="sm"
        className={isLimitReached ? 'border-amber-500/40' : 'border-[#34D399]/30'}
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <span
              className={[
                'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                isLimitReached
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]',
              ].join(' ')}
            >
              {isLimitReached ? (
                <PauseCircle className="h-4 w-4" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[#F1F5F9]">Free-Beta Usage Policy</h2>
                <StatusPill
                  status={isLimitReached ? 'processing' : 'ready'}
                  label={isLimitReached ? 'Limit Reached (Paused)' : 'Live Supabase Quotas'}
                />
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#F1F5F9]">
                When free-beta limits are reached, requests pause gracefully—paid APIs are never
                enabled automatically.
              </p>
              <p className="mt-1 text-[11px] text-[#94A3B8]">
                Document counts, storage totals, and AI Neuron consumption are queried live from
                PostgreSQL and <code className="text-[#F1F5F9]">usage_records</code>.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadUsage()}
              disabled={isLoading}
              leftIcon={
                <RefreshCw className={['h-3.5 w-3.5', isLoading ? 'animate-spin' : ''].join(' ')} />
              }
            >
              Refresh
            </Button>
          </div>
        </div>
      </Card>

      {/* Live Limit Reached / Approaching Warning Callout */}
      {!isLoading && !loadError && (isLimitReached || isApproachingLimit) && (
        <div
          role="status"
          className={[
            'flex flex-col gap-2 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between',
            isLimitReached
              ? 'border-rose-500/35 bg-rose-500/10'
              : 'border-amber-500/35 bg-amber-500/10',
          ].join(' ')}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className={[
                'mt-0.5 h-4 w-4 shrink-0',
                isLimitReached ? 'text-rose-300' : 'text-amber-300',
              ].join(' ')}
            />
            <div className="text-xs">
              <p className="font-semibold text-[#F1F5F9]">
                {isLimitReached
                  ? 'Free-Beta Limit Reached — New Uploads Paused'
                  : 'Approaching Free-Beta Document or Storage Limit'}
              </p>
              <p className="mt-0.5 text-[#94A3B8]">
                {isLimitReached
                  ? 'Delete existing documents in your Library to free quota before uploading new PDFs. Reading and CSV export remain available.'
                  : `You have used ${docCount} of ${maxDocs} documents and ${formatBytes(totalSizeBytes)} of ${formatBytes(maxStorageBytes)}.`}
              </p>
            </div>
          </div>
          <Link to="/documents" className="shrink-0">
            <Button variant="secondary" size="sm">
              Manage Library
            </Button>
          </Link>
        </div>
      )}

      {loadError && (
        <Card className="border-rose-500/35 bg-rose-500/5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div className="text-xs">
                <p className="font-semibold text-[#F1F5F9]">Unable to load usage telemetry</p>
                <p className="mt-0.5 text-rose-200/90">{loadError}</p>
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadUsage()}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              Retry
            </Button>
          </div>
        </Card>
      )}

      {/* Quota Progress Cards */}
      {isLoading ? (
        <Card className="flex flex-col items-center justify-center py-12 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-[#34D399]" />
          <p className="mt-3 text-sm font-medium text-[#F1F5F9]">Loading live usage meters…</p>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Querying documents and usage_records from Supabase.
          </p>
        </Card>
      ) : (
        <section
          aria-label="Free-beta quota meters"
          className="grid grid-cols-1 gap-4 md:grid-cols-2"
        >
          {meters.map((metric) => {
            const isFailure = metric.id === 'failures';
            const percent = Math.round(metric.ratio * 100);

            const icon =
              metric.id === 'documents' ? (
                <Files className="h-4 w-4" />
              ) : metric.id === 'ai-neurons' ? (
                <Cpu className="h-4 w-4" />
              ) : metric.id === 'storage' ? (
                <HardDrive className="h-4 w-4" />
              ) : (
                <AlertTriangle className="h-4 w-4" />
              );

            return (
              <Card key={metric.id} hoverable>
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#232B36] bg-[#12171D] text-[#34D399]">
                        {icon}
                      </span>
                      <div>
                        <CardTitle className="text-sm">{metric.label}</CardTitle>
                        <p className="text-[11px] text-[#94A3B8]">{metric.resetPeriodLabel}</p>
                      </div>
                    </div>
                    <Badge
                      variant={
                        isFailure
                          ? totalFailureCount > 0
                            ? 'warning'
                            : 'accent'
                          : metric.ratio >= 1
                            ? 'danger'
                            : metric.ratio >= 0.75
                              ? 'warning'
                              : 'outline'
                      }
                      size="sm"
                    >
                      {percent}%
                    </Badge>
                  </div>
                </CardHeader>

                <CardContent>
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="font-mono text-xl font-semibold text-[#F1F5F9]">
                      {metric.usedDisplay}{' '}
                      <span className="text-xs font-normal text-[#94A3B8]">
                        / {metric.limitDisplay}
                      </span>
                    </p>
                    <span className="font-mono text-xs text-[#94A3B8]">
                      {metric.remainingDisplay}
                    </span>
                  </div>

                  <div
                    role="progressbar"
                    aria-valuenow={metric.ariaValueNow}
                    aria-valuemin={0}
                    aria-valuemax={metric.ariaValueMax}
                    aria-label={metric.label}
                    className="mt-3 h-2 w-full overflow-hidden rounded-full border border-[#232B36] bg-[#12171D]"
                  >
                    <div
                      className={[
                        'dm-transition h-full rounded-full',
                        getBarColorClass(metric.ratio, isFailure),
                      ].join(' ')}
                      style={{ width: `${percent}%` }}
                    />
                  </div>

                  <p className="mt-3 text-xs leading-relaxed text-[#94A3B8]">
                    {metric.description}
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </section>
      )}

      {/* Telemetry Breakdown & Infrastructure Reference */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#34D399]" />
              <CardTitle>Usage Telemetry &amp; Infrastructure Limits</CardTitle>
            </div>
            <CardDescription>
              Live <code className="text-[#F1F5F9]">usage_records</code> counters and ₹0 Free-tier
              boundaries.
            </CardDescription>
          </CardHeader>

          <CardContent>
            <dl className="divide-y divide-[#232B36] text-xs">
              <div className="flex flex-col gap-1 py-3 first:pt-0 sm:flex-row sm:items-center sm:justify-between">
                <dt className="font-medium text-[#F1F5F9]">Document Uploads (24h / All-time)</dt>
                <dd className="font-mono text-[#94A3B8]">
                  {usage ? usage.usageTelemetry24h.document_upload : 0} /{' '}
                  {usage ? usage.usageTelemetry.document_upload : 0}
                </dd>
              </div>
              <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                <dt className="font-medium text-[#F1F5F9]">OCR Pages Processed (24h / All-time)</dt>
                <dd className="font-mono text-[#94A3B8]">
                  {usage ? usage.usageTelemetry24h.ocr_page : 0} /{' '}
                  {usage ? usage.usageTelemetry.ocr_page : 0}
                </dd>
              </div>
              <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                <dt className="font-medium text-[#F1F5F9]">AI Neurons: Chat / Summary / Extract / Embed (24h)</dt>
                <dd className="font-mono text-[#94A3B8]">
                  {usage ? usage.usageTelemetry24h.ai_chat : 0} /{' '}
                  {usage ? usage.usageTelemetry24h.ai_summary : 0} /{' '}
                  {usage ? usage.usageTelemetry24h.ai_extract : 0} /{' '}
                  {usage ? usage.usageTelemetry24h.ai_embed : 0}
                </dd>
              </div>
              <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                <dt className="font-medium text-[#F1F5F9]">Cloudflare Workers AI Free Tier</dt>
                <dd className="font-mono text-[#94A3B8]">
                  10,000 Neurons / day • Resets 00:00 UTC
                </dd>
              </div>
              <div className="flex flex-col gap-1 py-3 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                <dt className="font-medium text-[#F1F5F9]">Supabase Free Storage &amp; Database</dt>
                <dd className="font-mono text-[#94A3B8]">
                  1 GB Storage Pool • {formatBytes(maxStorageBytes)} / user cap
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Card className="lg:col-span-5 flex flex-col justify-between">
          <div>
            <CardHeader>
              <CardTitle>How Requests Stay Within Quota</CardTitle>
              <CardDescription>
                Client-first extraction protects server CPU and Neuron budgets.
              </CardDescription>
            </CardHeader>

            <CardContent>
              <ul className="flex flex-col gap-2.5 text-xs leading-relaxed text-[#94A3B8]">
                <li>
                  • PDF validation and text extraction run in your browser via PDF.js without
                  burning server CPU.
                </li>
                <li>
                  • Optional Tesseract.js OCR stays off by default for native-text PDFs.
                </li>
                <li>
                  • Compact Llama 3.1 8B / 3.2 1B and BGE-small embeddings minimize Neuron burn in
                  Phase 4.
                </li>
              </ul>
            </CardContent>
          </div>

          <div className="mt-5 flex flex-wrap gap-2 border-t border-[#232B36] pt-4">
            <Link to="/upload" className="flex-1 min-w-[130px]">
              <Button
                variant="primary"
                size="sm"
                fullWidth
                leftIcon={<UploadCloud className="h-3.5 w-3.5" />}
              >
                Upload PDF
              </Button>
            </Link>
            <Link to="/documents" className="flex-1 min-w-[130px]">
              <Button variant="outline" size="sm" fullWidth>
                Manage Library
              </Button>
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
