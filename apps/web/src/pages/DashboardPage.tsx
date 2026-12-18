import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Cpu,
  FileText,
  Files,
  HardDrive,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Search,
  Sparkles,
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
  EmptyState,
  Input,
  StatusPill,
} from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';
import {
  getUserDocumentUsage,
  listUserDocuments,
} from '@/lib/documents-service';
import {
  FREE_BETA_LIMITS,
  MAX_DOCUMENTS_PER_USER,
  MAX_USER_STORAGE_BYTES,
  type DocumentRecord,
  type DocumentUsageSummary,
} from '@/types/documents';

const DAILY_NEURONS_LIMIT = 10_000;
const RECENT_DOCUMENTS_LIMIT = 5;

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();

  const [searchQuery, setSearchQuery] = useState('');
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [usage, setUsage] = useState<DocumentUsageSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const displayName =
    profile?.full_name?.trim() ||
    (typeof user?.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name.trim()
      : '') ||
    user?.email ||
    'Workspace User';

  const loadDashboard = useCallback(async () => {
    if (!user?.id) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadError(null);
    try {
      const [docs, usageSummary] = await Promise.all([
        listUserDocuments(user.id),
        getUserDocumentUsage(user.id, FREE_BETA_LIMITS),
      ]);
      setDocuments(docs);
      setUsage(usageSummary);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load workspace dashboard.';
      setLoadError(message);
    } finally {
      setIsLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const recentDocuments = useMemo(
    () => documents.slice(0, RECENT_DOCUMENTS_LIMIT),
    [documents],
  );

  const statusCounts = useMemo(() => {
    if (usage) return usage.statusCounts;
    return {
      ready: documents.filter((d) => d.processing_status === 'ready').length,
      processing: documents.filter((d) => d.processing_status === 'processing').length,
      queued: documents.filter((d) => d.processing_status === 'queued').length,
      error: documents.filter((d) => d.processing_status === 'error').length,
    };
  }, [documents, usage]);

  const totalDocuments = usage?.documentCount ?? documents.length;
  const aiNeuronsUsed24h = usage?.aiNeuronsUsed24h ?? 0;
  const aiNeuronsPercent = Math.min(
    100,
    Math.round((aiNeuronsUsed24h / DAILY_NEURONS_LIMIT) * 100),
  );
  const totalStorageBytes = useMemo(() => {
    if (usage) return usage.totalSizeBytes;
    return documents.reduce((sum, doc) => sum + (Number(doc.size_bytes) || 0), 0);
  }, [documents, usage]);

  const storagePercent = Math.min(
    100,
    Math.round((totalStorageBytes / MAX_USER_STORAGE_BYTES) * 100),
  );

  const handleSearchSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = searchQuery.trim();
    navigate(trimmed ? `/documents?q=${encodeURIComponent(trimmed)}` : '/documents');
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Authenticated Workspace Header */}
      <Card elevated padding="sm" className="border-[#34D399]/25">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[#F1F5F9]">
                  Welcome back, {displayName}
                </h2>
                <StatusPill status="ready" label="Workspace Live" />
                {user?.email && user.email !== displayName && (
                  <Badge variant="outline" size="sm">
                    {user.email}
                  </Badge>
                )}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                Your documents, page-bounded chunks, and Free Beta storage quotas are synced live
                with Supabase. Grounded Workers AI Q&amp;A connects in Phase 4.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 self-start sm:self-center">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadDashboard()}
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

      {/* Search & Primary Action Bar */}
      <form
        onSubmit={handleSearchSubmit}
        className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
          <div className="w-full sm:max-w-md">
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search your document library…"
              aria-label="Search documents"
              leftIcon={<Search className="h-4 w-4" />}
            />
          </div>
          <Button type="submit" variant="secondary" size="md" className="sm:w-auto">
            Search Library
          </Button>
        </div>

        <Link to="/upload" className="shrink-0">
          <Button
            variant="primary"
            size="md"
            fullWidth
            leftIcon={<UploadCloud className="h-4 w-4" />}
          >
            Upload PDF
          </Button>
        </Link>
      </form>

      {loadError && (
        <Card className="border-rose-500/35 bg-rose-500/5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div className="text-xs">
                <p className="font-semibold text-[#F1F5F9]">Unable to load live dashboard metrics</p>
                <p className="mt-0.5 text-rose-200/90">{loadError}</p>
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadDashboard()}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              Retry
            </Button>
          </div>
        </Card>
      )}

      {/* Top Summary Cards */}
      <section
        aria-label="Workspace summary metrics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <Card hoverable>
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-[#94A3B8]">Total Documents</p>
              <p className="mt-2 font-mono text-2xl font-semibold text-[#F1F5F9]">
                {isLoading ? '—' : totalDocuments}
              </p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#232B36] bg-[#12171D] text-[#34D399]">
              <Files className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 text-xs text-[#94A3B8]">
            {isLoading
              ? 'Loading document count…'
              : `${totalDocuments} / ${MAX_DOCUMENTS_PER_USER} Free Beta limit`}
          </p>
        </Card>

        <Card hoverable>
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-[#94A3B8]">Processing Breakdown</p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <Badge variant="accent" size="sm">
                  {statusCounts.ready} Ready
                </Badge>
                <Badge variant="warning" size="sm">
                  {statusCounts.processing} Active
                </Badge>
                <Badge variant="muted" size="sm">
                  {statusCounts.queued} Queued
                </Badge>
              </div>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#232B36] bg-[#12171D] text-[#34D399]">
              <Activity className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 text-xs text-[#94A3B8]">
            {statusCounts.error} error{statusCounts.error === 1 ? '' : 's'} •{' '}
            {usage ? `${usage.totalPages.toLocaleString()} total pages` : 'Client PDF.js extraction'}
          </p>
        </Card>

        <Card hoverable>
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-[#94A3B8]">AI Neurons (Daily)</p>
              <p className="mt-2 font-mono text-2xl font-semibold text-[#F1F5F9]">
                {isLoading ? '—' : aiNeuronsUsed24h.toLocaleString()}{' '}
                <span className="text-sm font-normal text-[#94A3B8]">/ 10,000</span>
              </p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#232B36] bg-[#12171D] text-[#34D399]">
              <Cpu className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 text-xs text-[#94A3B8]">
            Cloudflare Workers AI Free tier • Resets 00:00 UTC
          </p>
        </Card>

        <Card hoverable>
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-[#94A3B8]">Storage Used</p>
              <p className="mt-2 font-mono text-2xl font-semibold text-[#F1F5F9]">
                {isLoading ? '—' : formatBytes(totalStorageBytes)}
              </p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#232B36] bg-[#12171D] text-[#34D399]">
              <HardDrive className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 text-xs text-[#94A3B8]">
            {isLoading
              ? 'Loading storage usage…'
              : `of ${formatBytes(MAX_USER_STORAGE_BYTES)} user cap (1 GB pool)`}
          </p>
        </Card>
      </section>

      {/* Main Two-Column Content */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Recently Uploaded Documents */}
        <Card className="lg:col-span-7 flex flex-col">
          <CardHeader className="flex-row items-center justify-between gap-3">
            <div>
              <CardTitle>Recently Uploaded Documents</CardTitle>
              <CardDescription className="mt-1">
                Jump directly into a document workspace or browse your full library.
              </CardDescription>
            </div>
            <Link
              to="/documents"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#34D399] hover:text-[#6EE7B7] shrink-0"
            >
              <span>All documents</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>

          <CardContent className="flex-1">
            {isLoading ? (
              <div className="flex flex-col items-center justify-center py-10 text-center">
                <Loader2 className="h-5 w-5 animate-spin text-[#34D399]" />
                <p className="mt-2 text-xs text-[#94A3B8]">Loading recent documents…</p>
              </div>
            ) : recentDocuments.length === 0 ? (
              <EmptyState
                icon={<FileText className="h-5 w-5" />}
                title="No documents uploaded yet"
                description="Upload your first PDF to extract page-bounded text, store it privately in Supabase Storage, and open it in the Document Workspace."
                action={
                  <Link to="/upload">
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<UploadCloud className="h-3.5 w-3.5" />}
                    >
                      Upload Your First PDF
                    </Button>
                  </Link>
                }
              />
            ) : (
              <ul className="flex flex-col divide-y divide-[#232B36]">
                {recentDocuments.map((doc) => (
                  <li
                    key={doc.id}
                    className="py-3.5 first:pt-0 last:pb-0 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/documents/${doc.id}`}
                          className="truncate text-sm font-medium text-[#F1F5F9] hover:text-[#34D399] dm-transition"
                        >
                          {doc.name}
                        </Link>
                        <StatusPill status={doc.processing_status} />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#94A3B8]">
                        <span>{formatBytes(doc.size_bytes)}</span>
                        <span>{doc.page_count} pages</span>
                        <span>{formatDate(doc.created_at)}</span>
                      </div>
                      {doc.summary && (
                        <p className="mt-1 truncate text-xs text-[#64748B]">{doc.summary}</p>
                      )}
                    </div>

                    <div className="shrink-0">
                      <Link to={`/documents/${doc.id}`}>
                        <Button
                          variant="outline"
                          size="sm"
                          rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
                        >
                          Open Workspace
                        </Button>
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Activity & Usage Snapshot */}
        <Card className="lg:col-span-5 flex flex-col">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Activity &amp; Usage Snapshot</CardTitle>
              <Badge variant="accent" size="sm">
                ₹0 Free Beta
              </Badge>
            </div>
            <CardDescription>
              Live Free Beta storage meter and daily AI Neuron allocation.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-1 flex-col gap-5">
            {/* Usage Bars */}
            <div className="flex flex-col gap-3 rounded-lg border border-[#232B36] bg-[#12171D] p-3.5">
              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#94A3B8]">Daily AI Neurons</span>
                  <span className="font-mono text-[#F1F5F9]">
                    {aiNeuronsUsed24h.toLocaleString()} / {DAILY_NEURONS_LIMIT.toLocaleString()}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={aiNeuronsUsed24h}
                  aria-valuemin={0}
                  aria-valuemax={DAILY_NEURONS_LIMIT}
                  aria-label="Daily AI Neurons used"
                  className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#232B36]"
                >
                  <div
                    className={[
                      'dm-transition h-full rounded-full',
                      aiNeuronsPercent >= 90
                        ? 'bg-rose-400'
                        : aiNeuronsPercent >= 75
                          ? 'bg-amber-400'
                          : 'bg-[#34D399]',
                    ].join(' ')}
                    style={{ width: `${aiNeuronsPercent}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#94A3B8]">User Storage Quota</span>
                  <span className="font-mono text-[#F1F5F9]">
                    {formatBytes(totalStorageBytes)} / {formatBytes(MAX_USER_STORAGE_BYTES)}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={totalStorageBytes}
                  aria-valuemin={0}
                  aria-valuemax={MAX_USER_STORAGE_BYTES}
                  aria-label="User storage used"
                  className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#232B36]"
                >
                  <div
                    className={[
                      'dm-transition h-full rounded-full',
                      storagePercent >= 90
                        ? 'bg-rose-400'
                        : storagePercent >= 75
                          ? 'bg-amber-400'
                          : 'bg-[#34D399]',
                    ].join(' ')}
                    style={{ width: `${storagePercent}%` }}
                  />
                </div>
              </div>

              <p className="text-[11px] leading-relaxed text-[#94A3B8]">
                When free-beta limits are reached, requests pause gracefully—paid APIs are never
                enabled automatically.
              </p>
            </div>

            {/* Live Telemetry Snapshot */}
            <div>
              <h4 className="text-xs font-medium uppercase tracking-wider text-[#94A3B8]">
                24h Telemetry Summary
              </h4>
              <ul className="mt-2.5 flex flex-col gap-2">
                <li className="flex items-center justify-between rounded-lg border border-[#232B36] bg-[#12171D]/70 px-3 py-2 text-xs">
                  <span className="text-[#94A3B8]">Document uploads (24h)</span>
                  <span className="font-mono text-[#F1F5F9]">
                    {usage ? usage.usageTelemetry24h.document_upload : 0}
                  </span>
                </li>
                <li className="flex items-center justify-between rounded-lg border border-[#232B36] bg-[#12171D]/70 px-3 py-2 text-xs">
                  <span className="text-[#94A3B8]">OCR pages processed (24h)</span>
                  <span className="font-mono text-[#F1F5F9]">
                    {usage ? usage.usageTelemetry24h.ocr_page : 0}
                  </span>
                </li>
                <li className="flex items-center justify-between rounded-lg border border-[#232B36] bg-[#12171D]/70 px-3 py-2 text-xs">
                  <span className="text-[#94A3B8]">Processing failures (24h)</span>
                  <span className="font-mono text-[#F1F5F9]">
                    {usage ? usage.usageTelemetry24h.processing_failure : 0}
                  </span>
                </li>
              </ul>
            </div>

            <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
              <Link to="/usage" className="flex-1 min-w-[140px]">
                <Button variant="secondary" size="sm" fullWidth>
                  Usage &amp; Quotas
                </Button>
              </Link>
              <Link to="/chat" className="flex-1 min-w-[140px]">
                <Button
                  variant="outline"
                  size="sm"
                  fullWidth
                  leftIcon={<MessageSquareText className="h-3.5 w-3.5 text-[#34D399]" />}
                >
                  AI Chat
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
