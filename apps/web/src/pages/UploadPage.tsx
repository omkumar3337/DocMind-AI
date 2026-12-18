import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  FileWarning,
  HardDrive,
  Loader2,
  RefreshCw,
  ScanText,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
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
  StatusPill,
} from '@/components/ui';
import type { StatusTone } from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';
import {
  getUserDocumentUsage,
  uploadAndProcessDocument,
} from '@/lib/documents-service';
import { isAbortError } from '@/lib/pdf-extractor';
import { validatePdfFile, type PdfValidationCheck } from '@/lib/pdf-validation';
import {
  FREE_BETA_LIMITS,
  MAX_DOCUMENTS_PER_USER,
  MAX_FILE_SIZE_BYTES,
  MAX_PDF_PAGES,
  MAX_USER_STORAGE_BYTES,
  type DocumentUsageSummary,
  type UploadProgressStage,
} from '@/types/documents';

type QueueItemStatus =
  | 'queued'
  | 'processing'
  | 'ready'
  | 'error'
  | 'cancelled'
  | 'invalid';

interface QueuedUploadItem {
  id: string;
  file: File;
  fileName: string;
  sizeBytes: number;
  mimeType: string;
  enableOcr: boolean;
  isValid: boolean;
  checks: PdfValidationCheck[];
  status: QueueItemStatus;
  stage: UploadProgressStage | 'queued';
  progressPercent: number;
  stageMessage: string;
  pageCount: number | null;
  documentId: string | null;
  usedOcr: boolean;
  ocrPageCount: number;
  errorMessage: string | null;
  needsOcrRetry: boolean;
  isQuotaError: boolean;
}

const STAGE_LABELS: Record<UploadProgressStage | 'queued', string> = {
  queued: 'Queued',
  validating: 'Validating PDF',
  'checking-quota': 'Checking Quota',
  extracting: 'Extracting Text',
  ocr: 'Running OCR',
  chunking: 'Creating Chunks',
  uploading: 'Uploading PDF',
  saving: 'Saving Metadata',
  ready: 'Ready',
  error: 'Failed',
};

const PIPELINE_STEPS: Array<{ stage: UploadProgressStage; label: string }> = [
  { stage: 'validating', label: 'Validate' },
  { stage: 'extracting', label: 'Extract' },
  { stage: 'ocr', label: 'OCR' },
  { stage: 'uploading', label: 'Upload' },
  { stage: 'saving', label: 'Save' },
  { stage: 'ready', label: 'Ready' },
];

const STAGE_ORDER: Record<UploadProgressStage | 'queued', number> = {
  queued: 0,
  validating: 1,
  'checking-quota': 1,
  extracting: 2,
  ocr: 3,
  chunking: 3,
  uploading: 4,
  saving: 5,
  ready: 6,
  error: -1,
};

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isScannedPdfError(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes('scanned') ||
    normalized.includes('optional ocr') ||
    normalized.includes('image-only')
  );
}

function isQuotaLimitError(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes('free beta limit') ||
    normalized.includes('storage quota exceeded') ||
    normalized.includes('documents)') ||
    normalized.includes('total limit')
  );
}

function getItemStatusTone(item: QueuedUploadItem): StatusTone {
  switch (item.status) {
    case 'ready':
      return 'ready';
    case 'processing':
      return 'processing';
    case 'queued':
      return 'queued';
    case 'cancelled':
      return 'neutral';
    case 'error':
    case 'invalid':
      return 'error';
  }
}

function getItemStatusLabel(item: QueuedUploadItem): string {
  switch (item.status) {
    case 'ready':
      return 'Ready';
    case 'processing':
      return STAGE_LABELS[item.stage];
    case 'queued':
      return 'Queued';
    case 'cancelled':
      return 'Cancelled';
    case 'invalid':
      return 'Validation Failed';
    case 'error':
      return item.needsOcrRetry ? 'OCR Required' : 'Error';
  }
}

export default function UploadPage() {
  const { user } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const processingIdsRef = useRef<Set<string>>(new Set());

  const [isDragging, setIsDragging] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [ocrEnabled, setOcrEnabled] = useState(false);
  const [queue, setQueue] = useState<QueuedUploadItem[]>([]);
  const [usage, setUsage] = useState<DocumentUsageSummary | null>(null);
  const [usageError, setUsageError] = useState<string | null>(null);

  const loadUsage = useCallback(async () => {
    if (!user?.id) return;
    try {
      setUsageError(null);
      const summary = await getUserDocumentUsage(user.id, FREE_BETA_LIMITS);
      setUsage(summary);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load current quota usage.';
      setUsageError(msg);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadUsage();
  }, [loadUsage]);

  useEffect(() => {
    const controllers = abortControllersRef.current;
    return () => {
      controllers.forEach((controller) => controller.abort());
      controllers.clear();
    };
  }, []);

  const updateQueueItem = useCallback(
    (id: string, updater: (item: QueuedUploadItem) => QueuedUploadItem) => {
      setQueue((prev) => prev.map((item) => (item.id === id ? updater(item) : item)));
    },
    [],
  );

  const startUpload = useCallback(
    async (item: QueuedUploadItem, overrideOcr?: boolean) => {
      if (!user?.id) {
        updateQueueItem(item.id, (curr) => ({
          ...curr,
          status: 'error',
          stage: 'error',
          progressPercent: 0,
          stageMessage: 'You must be signed in to upload documents.',
          errorMessage: 'You must be signed in to upload documents.',
        }));
        return;
      }

      if (processingIdsRef.current.has(item.id)) return;
      processingIdsRef.current.add(item.id);

      const effectiveOcr = overrideOcr ?? item.enableOcr;
      const controller = new AbortController();
      abortControllersRef.current.set(item.id, controller);

      updateQueueItem(item.id, (curr) => ({
        ...curr,
        enableOcr: effectiveOcr,
        status: 'processing',
        stage: 'validating',
        progressPercent: 5,
        stageMessage: 'Starting PDF validation and processing...',
        errorMessage: null,
        needsOcrRetry: false,
        isQuotaError: false,
      }));

      try {
        const result = await uploadAndProcessDocument({
          file: item.file,
          userId: user.id,
          enableOcr: effectiveOcr,
          limits: FREE_BETA_LIMITS,
          signal: controller.signal,
          onProgress: (event) => {
            updateQueueItem(item.id, (curr) => ({
              ...curr,
              status: event.stage === 'ready' ? 'ready' : event.stage === 'error' ? 'error' : 'processing',
              stage: event.stage,
              progressPercent: event.progress,
              stageMessage: event.message,
              pageCount:
                event.stage === 'extracting' && typeof event.totalPages === 'number'
                  ? event.totalPages
                  : curr.pageCount,
            }));
          },
        });

        updateQueueItem(item.id, (curr) => ({
          ...curr,
          status: 'ready',
          stage: 'ready',
          progressPercent: 100,
          stageMessage: result.usedOcr
            ? `Ready (${result.ocrPageCount} page${result.ocrPageCount === 1 ? '' : 's'} processed via OCR).`
            : 'Document processed, chunked, and saved.',
          pageCount: result.document.page_count,
          documentId: result.document.id,
          usedOcr: result.usedOcr,
          ocrPageCount: result.ocrPageCount,
          errorMessage: null,
          needsOcrRetry: false,
          isQuotaError: false,
        }));

        void loadUsage();
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) {
          updateQueueItem(item.id, (curr) => ({
            ...curr,
            status: 'cancelled',
            stage: 'error',
            progressPercent: 0,
            stageMessage: 'Upload cancelled by user.',
            errorMessage: 'Upload and processing cancelled. No partial document was kept.',
            needsOcrRetry: false,
            isQuotaError: false,
          }));
        } else {
          const message = err instanceof Error ? err.message : 'Failed to process and upload PDF.';
          const scannedNeedsOcr = !effectiveOcr && isScannedPdfError(message);
          const quotaHit = isQuotaLimitError(message);

          updateQueueItem(item.id, (curr) => ({
            ...curr,
            status: 'error',
            stage: 'error',
            progressPercent: 0,
            stageMessage: message,
            errorMessage: message,
            needsOcrRetry: scannedNeedsOcr,
            isQuotaError: quotaHit,
          }));
        }
      } finally {
        abortControllersRef.current.delete(item.id);
        processingIdsRef.current.delete(item.id);
      }
    },
    [loadUsage, updateQueueItem, user?.id],
  );

  // Sequentially start the next queued valid item whenever nothing is actively processing
  useEffect(() => {
    const hasActive = queue.some((item) => item.status === 'processing');
    if (hasActive) return;

    const nextQueued = queue.find((item) => item.isValid && item.status === 'queued');
    if (nextQueued) {
      void startUpload(nextQueued);
    }
  }, [queue, startUpload]);

  const handleCancelItem = (id: string) => {
    const controller = abortControllersRef.current.get(id);
    if (controller) {
      controller.abort();
      return;
    }

    // If it was still queued and hasn't started yet
    updateQueueItem(id, (curr) =>
      curr.status === 'queued'
        ? {
            ...curr,
            status: 'cancelled',
            stage: 'error',
            progressPercent: 0,
            stageMessage: 'Upload cancelled before starting.',
            errorMessage: 'Upload cancelled by user.',
          }
        : curr,
    );
  };

  const handleRetryWithOcr = (item: QueuedUploadItem) => {
    setOcrEnabled(true);
    void startUpload(item, true);
  };

  const handleRetryItem = (item: QueuedUploadItem) => {
    void startUpload(item, ocrEnabled);
  };

  const processFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setIsValidating(true);

    try {
      const files = Array.from(fileList);
      const validatedItems: QueuedUploadItem[] = await Promise.all(
        files.map(async (file, index) => {
          const result = await validatePdfFile(file, MAX_FILE_SIZE_BYTES);
          return {
            id: `${Date.now()}-${index}-${crypto.randomUUID().slice(0, 8)}`,
            file,
            fileName: file.name,
            sizeBytes: file.size,
            mimeType: file.type || '(empty)',
            enableOcr: ocrEnabled,
            isValid: result.valid,
            checks: result.checks,
            status: result.valid ? 'queued' : 'invalid',
            stage: result.valid ? 'queued' : 'error',
            progressPercent: 0,
            stageMessage: result.valid
              ? 'Local PDF checks passed — queued for extraction and upload.'
              : result.error ?? 'Client-side validation failed.',
            pageCount: null,
            documentId: null,
            usedOcr: false,
            ocrPageCount: 0,
            errorMessage: result.valid ? null : result.error,
            needsOcrRetry: false,
            isQuotaError: false,
          };
        }),
      );

      setQueue((prev) => [...validatedItems, ...prev]);
    } finally {
      setIsValidating(false);
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    await processFiles(event.target.files);
    event.target.value = '';
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    await processFiles(event.dataTransfer.files);
  };

  const removeItem = (id: string) => {
    const controller = abortControllersRef.current.get(id);
    if (controller) {
      controller.abort();
    }
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const clearCompletedAndFailed = () => {
    setQueue((prev) => prev.filter((item) => item.status === 'processing' || item.status === 'queued'));
  };

  const readyCount = queue.filter((i) => i.status === 'ready').length;
  const activeCount = queue.filter((i) => i.status === 'processing' || i.status === 'queued').length;
  const failedCount = queue.filter((i) => i.status === 'error' || i.status === 'invalid').length;

  const isDocLimitReached =
    usage !== null && usage.documentCount >= MAX_DOCUMENTS_PER_USER;
  const isStorageLimitReached =
    usage !== null && usage.remainingStorageBytes <= 0;

  return (
    <div className="flex flex-col gap-6">
      {/* Live Quota & Pipeline Banner */}
      <Card elevated padding="sm" className="border-[#34D399]/25">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[#F1F5F9]">
                  Client-First PDF Extraction &amp; Encrypted Upload
                </h2>
                <StatusPill status="ready" label="Live Storage & DB" />
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                PDFs are validated locally, extracted page-by-page in your browser via PDF.js,
                and saved privately to Supabase Storage with page-bounded chunks.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {usage && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#232B36] bg-[#12171D] px-3 py-1.5 text-xs">
                <HardDrive className="h-3.5 w-3.5 text-[#34D399]" />
                <span className="font-mono text-[#F1F5F9]">
                  {usage.documentCount} / {MAX_DOCUMENTS_PER_USER} docs
                </span>
                <span className="text-[#64748B]">•</span>
                <span className="font-mono text-[#94A3B8]">
                  {formatBytes(usage.totalSizeBytes)} / {formatBytes(MAX_USER_STORAGE_BYTES)}
                </span>
              </div>
            )}
            <Link to="/documents" className="shrink-0">
              <Button variant="outline" size="sm">
                Document Library
              </Button>
            </Link>
          </div>
        </div>
      </Card>

      {/* Free Beta Limit Reached Warning */}
      {(isDocLimitReached || isStorageLimitReached) && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <div className="text-xs">
              <p className="font-semibold text-[#F1F5F9]">
                {isDocLimitReached
                  ? `Free Beta document limit reached (${MAX_DOCUMENTS_PER_USER} documents)`
                  : `Free Beta storage limit reached (${formatBytes(MAX_USER_STORAGE_BYTES)})`}
              </p>
              <p className="mt-0.5 text-[#94A3B8]">
                Delete an existing document in your Library to free up space before uploading new PDFs.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link to="/documents">
              <Button variant="secondary" size="sm">
                Manage Library
              </Button>
            </Link>
            <Link to="/usage">
              <Button variant="outline" size="sm">
                View Quotas
              </Button>
            </Link>
          </div>
        </div>
      )}

      {usageError && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          <span>{usageError}</span>
          <Button variant="ghost" size="sm" onClick={() => void loadUsage()}>
            Retry
          </Button>
        </div>
      )}

      {/* Dropzone & OCR Configuration */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader>
            <CardTitle>Select or Drop PDF Files</CardTitle>
            <CardDescription>
              Supports native-text PDFs up to {formatBytes(MAX_FILE_SIZE_BYTES)} and{' '}
              {MAX_PDF_PAGES} pages per document.
            </CardDescription>
          </CardHeader>

          <CardContent>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf"
              multiple
              onChange={handleFileChange}
              className="sr-only"
              aria-label="Choose PDF files to upload"
            />

            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={[
                'dm-transition flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-5 py-10 text-center',
                isDragging
                  ? 'border-[#34D399] bg-[#34D399]/10'
                  : 'border-[#232B36] bg-[#12171D]/70 hover:border-[#334155]',
              ].join(' ')}
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#232B36] bg-[#171D25] text-[#34D399]">
                <UploadCloud className="h-6 w-6" />
              </span>
              <p className="mt-4 text-sm font-medium text-[#F1F5F9]">
                {isDragging ? 'Drop PDF files to process and upload' : 'Drag and drop PDF documents here'}
              </p>
              <p className="mt-1 text-xs text-[#94A3B8]">
                Up to {formatBytes(MAX_FILE_SIZE_BYTES)} per file • Verified via{' '}
                <code className="text-[#F1F5F9]">%PDF-</code> signature check
              </p>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <Button
                  variant="primary"
                  size="md"
                  loading={isValidating}
                  onClick={() => fileInputRef.current?.click()}
                  leftIcon={<UploadCloud className="h-4 w-4" />}
                >
                  Choose PDF Files
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Optional OCR & Limits */}
        <Card className="lg:col-span-4 flex flex-col justify-between">
          <div>
            <CardHeader>
              <div className="flex items-center gap-2">
                <ScanText className="h-4 w-4 text-[#34D399]" />
                <CardTitle>Extraction &amp; OCR Options</CardTitle>
              </div>
              <CardDescription>
                Off by default for fast native-text PDF.js extraction.
              </CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
              <div className="rounded-lg border border-[#232B36] bg-[#12171D] p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <label
                    htmlFor="ocr-toggle"
                    className="text-xs font-medium leading-relaxed text-[#F1F5F9] cursor-pointer"
                  >
                    Enable Optional OCR (Tesseract.js) for scanned or image-only PDFs
                  </label>
                  <button
                    id="ocr-toggle"
                    type="button"
                    role="switch"
                    aria-checked={ocrEnabled}
                    onClick={() => setOcrEnabled((prev) => !prev)}
                    className={[
                      'dm-transition relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border p-0.5 cursor-pointer',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399]/60',
                      ocrEnabled
                        ? 'border-[#34D399]/60 bg-[#10B981]'
                        : 'border-[#334155] bg-[#171D25]',
                    ].join(' ')}
                  >
                    <span
                      className={[
                        'dm-transition inline-block h-4 w-4 rounded-full bg-[#F1F5F9]',
                        ocrEnabled ? 'translate-x-5' : 'translate-x-0',
                      ].join(' ')}
                    />
                  </button>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-[#94A3B8]">
                  Current mode:{' '}
                  <strong className="text-[#F1F5F9]">
                    {ocrEnabled
                      ? 'Optional OCR Enabled (Tesseract.js)'
                      : 'Native-Text PDF.js Only (Recommended)'}
                  </strong>
                </p>
              </div>

              <div className="rounded-lg border border-[#232B36] bg-[#12171D] p-3.5 text-xs">
                <p className="font-medium text-[#F1F5F9]">Free Beta Upload Guardrails</p>
                <ul className="mt-2 flex flex-col gap-1.5 text-[11px] text-[#94A3B8]">
                  <li>• Max {formatBytes(MAX_FILE_SIZE_BYTES)} per PDF file</li>
                  <li>• Max {MAX_PDF_PAGES} pages per document</li>
                  <li>• Max {MAX_DOCUMENTS_PER_USER} documents per user</li>
                  <li>• Max {formatBytes(MAX_USER_STORAGE_BYTES)} total user storage</li>
                </ul>
              </div>
            </CardContent>
          </div>
        </Card>
      </div>

      {/* Upload Queue */}
      <Card>
        <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>Upload &amp; Processing Queue</CardTitle>
              {queue.length > 0 && (
                <>
                  {activeCount > 0 && (
                    <Badge variant="warning" size="sm">
                      {activeCount} active
                    </Badge>
                  )}
                  {readyCount > 0 && (
                    <Badge variant="accent" size="sm">
                      {readyCount} ready
                    </Badge>
                  )}
                  {failedCount > 0 && (
                    <Badge variant="danger" size="sm">
                      {failedCount} failed
                    </Badge>
                  )}
                </>
              )}
            </div>
            <CardDescription>
              Real-time progress across validation, PDF.js extraction, optional OCR, Storage upload,
              and chunk indexing.
            </CardDescription>
          </div>

          {queue.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={clearCompletedAndFailed}
                leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                disabled={queue.every(
                  (i) => i.status === 'processing' || i.status === 'queued',
                )}
              >
                Clear Finished
              </Button>
              <Link to="/documents">
                <Button variant="secondary" size="sm">
                  View Library
                </Button>
              </Link>
            </div>
          )}
        </CardHeader>

        <CardContent>
          {queue.length === 0 ? (
            <EmptyState
              icon={<FileCheck2 className="h-5 w-5" />}
              title="No files in queue"
              description="Drop a PDF above or click Choose PDF Files to validate, extract page-bounded text, and store it securely in your library."
            />
          ) : (
            <ul className="flex flex-col gap-4">
              {queue.map((item) => {
                const isProcessing = item.status === 'processing';
                const isQueued = item.status === 'queued';
                const isReady = item.status === 'ready';
                const isErrorLike =
                  item.status === 'error' ||
                  item.status === 'invalid' ||
                  item.status === 'cancelled';

                const activeStepIndex = STAGE_ORDER[item.stage] ?? 0;

                return (
                  <li
                    key={item.id}
                    className={[
                      'rounded-xl border p-4',
                      isReady
                        ? 'border-[#34D399]/35 bg-[#12171D]'
                        : item.status === 'error' || item.status === 'invalid'
                          ? 'border-rose-500/35 bg-rose-500/5'
                          : 'border-[#232B36] bg-[#12171D]',
                    ].join(' ')}
                  >
                    {/* Header Row */}
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {isReady ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34D399]" />
                          ) : isProcessing ? (
                            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#34D399]" />
                          ) : isErrorLike ? (
                            <FileWarning className="h-4 w-4 shrink-0 text-rose-400" />
                          ) : (
                            <FileCheck2 className="h-4 w-4 shrink-0 text-sky-400" />
                          )}
                          <span className="truncate font-mono text-sm font-medium text-[#F1F5F9]">
                            {item.fileName}
                          </span>
                          <StatusPill
                            status={getItemStatusTone(item)}
                            label={getItemStatusLabel(item)}
                            pulse={isProcessing}
                          />
                          {item.enableOcr && (
                            <Badge variant="muted" size="sm">
                              OCR Enabled
                            </Badge>
                          )}
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#94A3B8]">
                          <span>Size: {formatBytes(item.sizeBytes)}</span>
                          <span>
                            Pages: {item.pageCount !== null ? item.pageCount : 'Detecting…'}
                          </span>
                          <span>Stage: {STAGE_LABELS[item.stage]}</span>
                        </div>
                      </div>

                      {/* Item Action Buttons */}
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {(isProcessing || isQueued) && (
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => handleCancelItem(item.id)}
                            leftIcon={<Ban className="h-3.5 w-3.5" />}
                          >
                            Cancel
                          </Button>
                        )}

                        {isReady && item.documentId && (
                          <>
                            <Link to={`/documents/${item.documentId}`}>
                              <Button
                                variant="primary"
                                size="sm"
                                rightIcon={<ExternalLink className="h-3.5 w-3.5" />}
                              >
                                Open Workspace
                              </Button>
                            </Link>
                            <Link to="/documents">
                              <Button variant="outline" size="sm">
                                Library
                              </Button>
                            </Link>
                          </>
                        )}

                        {(item.status === 'error' || item.status === 'cancelled') &&
                          !item.needsOcrRetry && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleRetryItem(item)}
                              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                            >
                              Retry
                            </Button>
                          )}

                        {!isProcessing && !isQueued && (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Remove ${item.fileName} from queue`}
                            onClick={() => removeItem(item.id)}
                            leftIcon={<X className="h-3.5 w-3.5" />}
                            className="text-[#94A3B8] hover:text-[#F1F5F9]"
                          >
                            Remove
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Progress Bar & Live Stage Message */}
                    <div className="mt-3">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
                        <span className="truncate">{item.stageMessage}</span>
                        <span className="shrink-0 font-mono text-[#F1F5F9]">
                          {item.progressPercent}%
                        </span>
                      </div>
                      <div
                        role="progressbar"
                        aria-valuenow={item.progressPercent}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`Upload progress for ${item.fileName}`}
                        className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#232B36]"
                      >
                        <div
                          className={[
                            'dm-transition h-full rounded-full',
                            item.status === 'error' || item.status === 'invalid'
                              ? 'bg-rose-400'
                              : item.status === 'cancelled'
                                ? 'bg-[#64748B]'
                                : 'bg-[#34D399]',
                          ].join(' ')}
                          style={{ width: `${item.progressPercent}%` }}
                        />
                      </div>

                      {/* Stage Step Pills */}
                      {item.isValid && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          {PIPELINE_STEPS.filter(
                            (step) => step.stage !== 'ocr' || item.enableOcr || item.usedOcr,
                          ).map((step) => {
                            const stepIdx = STAGE_ORDER[step.stage];
                            const completed =
                              item.status === 'ready' ||
                              (activeStepIndex > stepIdx && activeStepIndex !== -1);
                            const current =
                              item.status === 'processing' && activeStepIndex === stepIdx;

                            return (
                              <span
                                key={step.stage}
                                className={[
                                  'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium',
                                  completed
                                    ? 'border-[#34D399]/35 bg-[#34D399]/10 text-[#34D399]'
                                    : current
                                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                                      : 'border-[#232B36] bg-[#171D25] text-[#64748B]',
                                ].join(' ')}
                              >
                                {step.label}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Scanned PDF Detected -> Actionable OCR Retry Prompt */}
                    {item.needsOcrRetry && (
                      <div
                        role="alert"
                        className="mt-3 flex flex-col gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex items-start gap-2.5">
                          <ScanText className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                          <div className="text-xs">
                            <p className="font-semibold text-[#F1F5F9]">
                              Scanned or Image-Only PDF Detected
                            </p>
                            <p className="mt-0.5 text-[#94A3B8]">
                              Very little selectable text was found. Retry this file with optional
                              client-side Tesseract.js OCR enabled to extract text from scanned pages.
                            </p>
                          </div>
                        </div>
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => handleRetryWithOcr(item)}
                          leftIcon={<ScanText className="h-3.5 w-3.5" />}
                          className="shrink-0"
                        >
                          Retry with Optional OCR
                        </Button>
                      </div>
                    )}

                    {/* Free Beta Quota Error Callout */}
                    {item.isQuotaError && item.errorMessage && (
                      <div
                        role="alert"
                        className="mt-3 flex flex-col gap-3 rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex items-start gap-2.5">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                          <div className="text-xs">
                            <p className="font-semibold text-[#F1F5F9]">Free Beta Quota Reached</p>
                            <p className="mt-0.5 text-rose-200/90">{item.errorMessage}</p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Link to="/documents">
                            <Button variant="secondary" size="sm">
                              Manage Documents
                            </Button>
                          </Link>
                          <Link to="/usage">
                            <Button variant="outline" size="sm">
                              Usage
                            </Button>
                          </Link>
                        </div>
                      </div>
                    )}

                    {/* Validation Breakdown when local validation failed */}
                    {!item.isValid && (
                      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {item.checks.map((check) => (
                          <div
                            key={check.id}
                            className="flex items-start gap-2 rounded-lg border border-[#232B36] bg-[#171D25] px-3 py-2 text-xs"
                          >
                            {check.passed ? (
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#34D399]" />
                            ) : (
                              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                            )}
                            <div className="min-w-0">
                              <p className="font-medium text-[#F1F5F9]">{check.label}</p>
                              <p className="mt-0.5 text-[11px] text-[#94A3B8] break-words">
                                {check.detail}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
