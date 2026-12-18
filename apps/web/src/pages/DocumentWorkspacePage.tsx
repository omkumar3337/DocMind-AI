import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  FileText,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  StatusPill,
  Textarea,
} from '@/components/ui';
import {
  createSignedDocumentUrl,
  getDocumentWithChunks,
} from '@/lib/documents-service';
import {
  embedDocumentChunks,
  extractDocumentStructured,
  sendGroundedChat,
  summarizeDocument,
  WorkerApiError,
} from '@/lib/worker-api';
import type {
  CitationSource,
  DocumentChunkRecord,
  DocumentRecord,
  StructuredExtractionData,
} from '@/types/documents';

type LeftViewMode = 'text' | 'preview';
type RightPanelTab = 'chat' | 'summary' | 'chunks';
type MobileWorkspaceTab = 'document' | 'panel';

const SIGNED_URL_TTL_SECONDS = 300;

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlightMatches(text: string, query: string): ReactNode {
  const trimmed = query.trim();
  if (!trimmed) return text;

  const regex = new RegExp(`(${escapeRegExp(trimmed)})`, 'gi');
  const parts = text.split(regex);
  if (parts.length <= 1) return text;

  const lowerQuery = trimmed.toLowerCase();
  return parts.map((part, index) =>
    part.toLowerCase() === lowerQuery ? (
      <mark
        key={`${index}-${part}`}
        className="rounded bg-[#34D399]/25 px-0.5 text-[#F1F5F9]"
      >
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

function escapeCsvCell(rawValue: string | number | null | undefined): string {
  const stringified = rawValue == null ? '' : String(rawValue);
  const neutralized = /^[=+\-@\t\r]/.test(stringified) ? `'${stringified}` : stringified;
  const escaped = neutralized.replace(/"/g, '""');
  return `"${escaped}"`;
}

function buildChunksCsv(chunks: DocumentChunkRecord[]): string {
  const headers = ['page_number', 'chunk_index', 'content'];
  const rows = chunks.map((chunk) =>
    [
      escapeCsvCell(chunk.page_number),
      escapeCsvCell(chunk.chunk_index),
      escapeCsvCell(chunk.content),
    ].join(','),
  );
  return [headers.map((h) => escapeCsvCell(h)).join(','), ...rows].join('\r\n');
}

export default function DocumentWorkspacePage() {
  const { id } = useParams<{ id: string }>();

  const [documentRecord, setDocumentRecord] = useState<DocumentRecord | null>(null);
  const [chunks, setChunks] = useState<DocumentChunkRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [leftViewMode, setLeftViewMode] = useState<LeftViewMode>('text');
  const [rightTab, setRightTab] = useState<RightPanelTab>('chat');
  const [mobileTab, setMobileTab] = useState<MobileWorkspaceTab>('document');

  const [activePage, setActivePage] = useState(1);
  const [pageJumpInput, setPageJumpInput] = useState('1');
  const [searchQuery, setSearchQuery] = useState('');

  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [chatConversationId, setChatConversationId] = useState<string | undefined>(undefined);
  const [chatMessages, setChatMessages] = useState<
    Array<{
      id: string;
      role: 'user' | 'assistant';
      content: string;
      sources?: CitationSource[];
      model?: string;
      estimatedNeurons?: number;
    }>
  >([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [summaryMeta, setSummaryMeta] = useState<{
    cached: boolean;
    model: string;
    estimatedNeurons: number;
  } | null>(null);

  const [extractLoading, setExtractLoading] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [extraction, setExtraction] = useState<StructuredExtractionData | null>(null);

  const [embedLoading, setEmbedLoading] = useState(false);
  const [embedStatus, setEmbedStatus] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    if (!id) {
      setLoadError('No document ID was provided in the route.');
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadError(null);
    setSignedUrl(null);
    setPreviewError(null);

    try {
      const result = await getDocumentWithChunks(id);
      setDocumentRecord(result.document);
      setChunks(result.chunks);
      const initialPage = result.chunks[0]?.page_number ?? 1;
      setActivePage(initialPage);
      setPageJumpInput(String(initialPage));
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to load this document workspace.';
      setLoadError(message);
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const totalPages = useMemo(() => {
    const docPages = documentRecord?.page_count ?? 0;
    const maxChunkPage = chunks.reduce((max, c) => Math.max(max, c.page_number), 0);
    return Math.max(1, docPages, maxChunkPage);
  }, [chunks, documentRecord?.page_count]);

  const goToPage = useCallback(
    (targetPage: number) => {
      const clamped = Math.max(1, Math.min(totalPages, Math.floor(targetPage)));
      setActivePage(clamped);
      setPageJumpInput(String(clamped));
    },
    [totalPages],
  );

  const fetchSignedPreviewUrl = useCallback(async () => {
    if (!documentRecord?.storage_path) return;
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const url = await createSignedDocumentUrl(
        documentRecord.storage_path,
        SIGNED_URL_TTL_SECONDS,
      );
      setSignedUrl(url);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to generate signed PDF preview URL.';
      setPreviewError(message);
    } finally {
      setPreviewLoading(false);
    }
  }, [documentRecord?.storage_path]);

  // Lazily request a short-lived signed URL only when switching to PDF Preview
  useEffect(() => {
    if (leftViewMode === 'preview' && !signedUrl && !previewLoading && !previewError) {
      void fetchSignedPreviewUrl();
    }
  }, [fetchSignedPreviewUrl, leftViewMode, previewError, previewLoading, signedUrl]);

  const activePageChunks = useMemo(
    () => chunks.filter((chunk) => chunk.page_number === activePage),
    [chunks, activePage],
  );

  const searchMatches = useMemo(() => {
    const trimmed = searchQuery.trim().toLowerCase();
    if (!trimmed) {
      return {
        totalMatches: 0,
        matchingPages: [] as Array<{ pageNumber: number; count: number }>,
      };
    }

    const countsByPage = new Map<number, number>();
    let totalMatches = 0;

    for (const chunk of chunks) {
      const haystack = chunk.content.toLowerCase();
      let idx = 0;
      let chunkMatches = 0;
      while (idx < haystack.length) {
        const found = haystack.indexOf(trimmed, idx);
        if (found === -1) break;
        chunkMatches += 1;
        idx = found + trimmed.length;
      }

      if (chunkMatches > 0) {
        totalMatches += chunkMatches;
        countsByPage.set(
          chunk.page_number,
          (countsByPage.get(chunk.page_number) ?? 0) + chunkMatches,
        );
      }
    }

    const matchingPages = Array.from(countsByPage.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([pageNumber, count]) => ({ pageNumber, count }));

    return { totalMatches, matchingPages };
  }, [chunks, searchQuery]);

  const totalExtractedChars = useMemo(
    () => chunks.reduce((sum, chunk) => sum + chunk.content.length, 0),
    [chunks],
  );

  const handleExportChunksCsv = () => {
    if (!documentRecord || chunks.length === 0) return;
    const csvContent = buildChunksCsv(chunks);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const baseName = documentRecord.name.replace(/\.pdf$/i, '') || 'document';
    anchor.href = url;
    anchor.download = `${baseName}-chunks.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  };

  const handleSendDocChat = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed || !documentRecord || chatLoading) return;

    setChatError(null);
    setChatLoading(true);
    const optimisticUserId = `user-${Date.now()}`;
    setChatMessages((prev) => [
      ...prev,
      { id: optimisticUserId, role: 'user', content: trimmed },
    ]);
    setChatInput('');

    try {
      const result = await sendGroundedChat({
        question: trimmed,
        documentIds: [documentRecord.id],
        conversationId: chatConversationId,
      });
      setChatConversationId(result.conversationId);
      setChatMessages((prev) => [
        ...prev,
        {
          id: result.assistantMessageId,
          role: 'assistant',
          content: result.answer,
          sources: result.sources,
          model: result.model,
          estimatedNeurons: result.estimatedNeurons,
        },
      ]);
    } catch (err) {
      const message =
        err instanceof WorkerApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to reach Workers AI chat endpoint.';
      setChatError(message);
    } finally {
      setChatLoading(false);
    }
  };

  const handleGenerateSummary = async (force = false) => {
    if (!documentRecord || summaryLoading) return;
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      const res = await summarizeDocument(documentRecord.id, force);
      setDocumentRecord((prev) => (prev ? { ...prev, summary: res.summary } : prev));
      setSummaryMeta({
        cached: res.cached,
        model: res.model,
        estimatedNeurons: res.estimatedNeurons,
      });
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Failed to generate AI summary.');
    } finally {
      setSummaryLoading(false);
    }
  };

  const handleExtractFields = async () => {
    if (!documentRecord || extractLoading) return;
    setExtractLoading(true);
    setExtractError(null);
    try {
      const res = await extractDocumentStructured(documentRecord.id);
      setExtraction(res.extraction);
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : 'Failed to extract structured fields.');
    } finally {
      setExtractLoading(false);
    }
  };

  const handleIndexEmbeddings = async () => {
    if (!documentRecord || embedLoading) return;
    setEmbedLoading(true);
    setEmbedStatus(null);
    setChatError(null);
    try {
      const res = await embedDocumentChunks(documentRecord.id);
      setEmbedStatus(
        res.embeddedCount > 0
          ? `Indexed ${res.embeddedCount} chunks (~${res.estimatedNeurons} Neurons)`
          : `All ${res.totalChunks} chunks already indexed (0 Neurons)`,
      );
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Failed to index document embeddings.');
    } finally {
      setEmbedLoading(false);
    }
  };

  if (isLoading) {
    return (
      <Card className="py-16">
        <div className="flex flex-col items-center justify-center gap-3 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-[#34D399]" />
          <p className="text-xs font-mono text-[#94A3B8]">
            Loading document metadata and page-bounded chunks…
          </p>
        </div>
      </Card>
    );
  }

  if (loadError || !documentRecord) {
    return (
      <EmptyState
        icon={<AlertCircle className="h-5 w-5 text-rose-400" />}
        title="Unable to open document workspace"
        description={
          loadError ??
          'The requested document was not found or you do not have permission to access it.'
        }
        action={
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Link to="/documents">
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                Back to Library
              </Button>
            </Link>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadWorkspace()}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              Retry
            </Button>
          </div>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Document Workspace Header */}
      <Card elevated padding="sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <Link
              to="/documents"
              aria-label="Back to Document Library"
              className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#232B36] bg-[#171D25] text-[#94A3B8] hover:border-[#334155] hover:text-[#F1F5F9]"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-sm font-semibold text-[#F1F5F9]">
                  {documentRecord.name}
                </h2>
                <StatusPill status={documentRecord.processing_status} />
                <Badge variant="muted" size="sm">
                  {documentRecord.page_count} {documentRecord.page_count === 1 ? 'page' : 'pages'}
                </Badge>
                <Badge variant="outline" size="sm">
                  {formatBytes(documentRecord.size_bytes)}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-[#94A3B8]">
                {chunks.length} page-bounded {chunks.length === 1 ? 'chunk' : 'chunks'} indexed •
                Private Supabase Storage object
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="Viewer mode"
              className="inline-flex rounded-lg border border-[#232B36] bg-[#0B0E12] p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={leftViewMode === 'text'}
                onClick={() => setLeftViewMode('text')}
                className={[
                  'dm-transition inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer',
                  leftViewMode === 'text'
                    ? 'bg-[#171D25] text-[#34D399]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]',
                ].join(' ')}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Extracted Text</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={leftViewMode === 'preview'}
                onClick={() => setLeftViewMode('preview')}
                className={[
                  'dm-transition inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer',
                  leftViewMode === 'preview'
                    ? 'bg-[#171D25] text-[#34D399]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]',
                ].join(' ')}
              >
                <Eye className="h-3.5 w-3.5" />
                <span>PDF Preview</span>
              </button>
            </div>
          </div>
        </div>
      </Card>

      {/* Mobile Pane Switcher */}
      <div className="flex rounded-lg border border-[#232B36] bg-[#12171D] p-1 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTab('document')}
          className={[
            'flex-1 rounded-md py-1.5 text-xs font-medium cursor-pointer',
            mobileTab === 'document'
              ? 'bg-[#171D25] text-[#34D399]'
              : 'text-[#94A3B8] hover:text-[#F1F5F9]',
          ].join(' ')}
        >
          Document
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('panel')}
          className={[
            'flex-1 rounded-md py-1.5 text-xs font-medium cursor-pointer',
            mobileTab === 'panel'
              ? 'bg-[#171D25] text-[#34D399]'
              : 'text-[#94A3B8] hover:text-[#F1F5F9]',
          ].join(' ')}
        >
          AI &amp; Info
        </button>
      </div>

      {/* Split-Screen Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Pane: Extracted Text OR PDF Preview */}
        <section
          aria-label="Document Viewer"
          className={[
            'lg:col-span-7 flex flex-col gap-4',
            mobileTab === 'document' ? 'flex' : 'hidden lg:flex',
          ].join(' ')}
        >
          {leftViewMode === 'text' ? (
            <Card padding="none" className="flex flex-col overflow-hidden">
              {/* Search & Page Controls Toolbar */}
              <div className="flex flex-col gap-3 border-b border-[#232B36] bg-[#12171D] p-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="w-full sm:max-w-xs">
                    <Input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search within document…"
                      aria-label="Search within document"
                      leftIcon={<Search className="h-3.5 w-3.5" />}
                      rightElement={
                        searchQuery ? (
                          <button
                            type="button"
                            onClick={() => setSearchQuery('')}
                            aria-label="Clear in-document search"
                            className="rounded p-0.5 text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        ) : undefined
                      }
                    />
                  </div>

                  {/* Page Navigation */}
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={activePage <= 1}
                      onClick={() => goToPage(activePage - 1)}
                      aria-label="Previous page"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </Button>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const parsed = Number.parseInt(pageJumpInput, 10);
                        if (!Number.isNaN(parsed)) {
                          goToPage(parsed);
                        } else {
                          setPageJumpInput(String(activePage));
                        }
                      }}
                      className="flex items-center gap-1.5 text-xs text-[#94A3B8]"
                    >
                      <span>Page</span>
                      <input
                        type="number"
                        min={1}
                        max={totalPages}
                        value={pageJumpInput}
                        onChange={(e) => setPageJumpInput(e.target.value)}
                        onBlur={() => {
                          const parsed = Number.parseInt(pageJumpInput, 10);
                          if (!Number.isNaN(parsed)) goToPage(parsed);
                          else setPageJumpInput(String(activePage));
                        }}
                        aria-label="Jump to page number"
                        className="h-8 w-14 rounded-md border border-[#232B36] bg-[#0B0E12] px-2 text-center font-mono text-xs text-[#F1F5F9] focus:border-[#34D399]/60 focus:outline-none"
                      />
                      <span className="font-mono">/ {totalPages}</span>
                    </form>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={activePage >= totalPages}
                      onClick={() => goToPage(activePage + 1)}
                      aria-label="Next page"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                {/* In-document Search Match Chips */}
                {searchQuery.trim() && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge
                      variant={searchMatches.totalMatches > 0 ? 'accent' : 'muted'}
                      size="sm"
                    >
                      {searchMatches.totalMatches}{' '}
                      {searchMatches.totalMatches === 1 ? 'match' : 'matches'}
                    </Badge>
                    {searchMatches.matchingPages.slice(0, 12).map((match) => (
                      <button
                        key={match.pageNumber}
                        type="button"
                        onClick={() => goToPage(match.pageNumber)}
                        className={[
                          'dm-transition rounded-md border px-2 py-0.5 font-mono text-[11px] cursor-pointer',
                          match.pageNumber === activePage
                            ? 'border-[#34D399]/50 bg-[#34D399]/15 text-[#34D399]'
                            : 'border-[#232B36] bg-[#171D25] text-[#94A3B8] hover:text-[#F1F5F9]',
                        ].join(' ')}
                      >
                        p.{match.pageNumber} ({match.count})
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Active Page Chunks View (renders ONLY active page to keep DOM light) */}
              <div className="flex min-h-[420px] flex-col gap-3 bg-[#0B0E12]/60 p-5">
                {chunks.length === 0 ? (
                  <EmptyState
                    icon={<FileText className="h-5 w-5" />}
                    title="No extracted text available"
                    description="This PDF appears to be scanned or yielded no readable text chunks. If needed, upload it again with Optional OCR enabled."
                    action={
                      <Link to="/upload">
                        <Button
                          variant="secondary"
                          size="sm"
                          leftIcon={<UploadCloud className="h-3.5 w-3.5" />}
                        >
                          Upload with Optional OCR
                        </Button>
                      </Link>
                    }
                  />
                ) : activePageChunks.length === 0 ? (
                  <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[#232B36] bg-[#12171D]/50 p-8 text-center">
                    <p className="text-sm font-medium text-[#F1F5F9]">
                      Page {activePage} has no extracted text
                    </p>
                    <p className="mt-1 max-w-sm text-xs text-[#94A3B8]">
                      Empty or image-only pages are skipped during chunk indexing to keep your
                      database compact.
                    </p>
                  </div>
                ) : (
                  activePageChunks.map((chunk) => (
                    <article
                      key={chunk.id}
                      className="rounded-xl border border-[#232B36] bg-[#12171D] p-4"
                    >
                      <div className="mb-2 flex items-center justify-between gap-2 text-[11px] font-mono text-[#94A3B8]">
                        <span>
                          Page {chunk.page_number} • Chunk #{chunk.chunk_index}
                        </span>
                        <span>{chunk.content.length} chars</span>
                      </div>
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#E2E8F0]">
                        {highlightMatches(chunk.content, searchQuery)}
                      </p>
                    </article>
                  ))
                )}
              </div>
            </Card>
          ) : (
            <Card padding="none" className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232B36] bg-[#12171D] px-4 py-3">
                <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
                  <Eye className="h-3.5 w-3.5 text-[#34D399]" />
                  <span>Short-lived private signed URL (5 min TTL)</span>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void fetchSignedPreviewUrl()}
                    disabled={previewLoading}
                    leftIcon={
                      <RefreshCw
                        className={['h-3.5 w-3.5', previewLoading ? 'animate-spin' : ''].join(' ')}
                      />
                    }
                  >
                    Refresh signed URL
                  </Button>
                  {signedUrl && (
                    <a href={signedUrl} target="_blank" rel="noopener noreferrer">
                      <Button
                        variant="secondary"
                        size="sm"
                        rightIcon={<ExternalLink className="h-3.5 w-3.5" />}
                      >
                        Open PDF in new tab
                      </Button>
                    </a>
                  )}
                </div>
              </div>

              <div className="min-h-[520px] bg-[#0B0E12]">
                {previewLoading ? (
                  <div className="flex h-[520px] flex-col items-center justify-center gap-3 text-center">
                    <Loader2 className="h-6 w-6 animate-spin text-[#34D399]" />
                    <p className="text-xs font-mono text-[#94A3B8]">
                      Generating short-lived Supabase signed URL…
                    </p>
                  </div>
                ) : previewError ? (
                  <div className="flex h-[520px] flex-col items-center justify-center gap-3 p-6 text-center">
                    <AlertCircle className="h-6 w-6 text-rose-400" />
                    <p className="text-sm font-medium text-[#F1F5F9]">
                      Unable to load PDF preview
                    </p>
                    <p className="max-w-md text-xs text-rose-200/90">{previewError}</p>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void fetchSignedPreviewUrl()}
                    >
                      Retry Signed URL
                    </Button>
                  </div>
                ) : signedUrl ? (
                  <iframe
                    src={signedUrl}
                    title={`PDF preview of ${documentRecord.name}`}
                    className="h-[600px] w-full border-0 bg-[#0B0E12]"
                  />
                ) : null}
              </div>
            </Card>
          )}
        </section>

        {/* Right Pane: Intelligence & Export Panel */}
        <aside
          aria-label="Intelligence and Export Panel"
          className={[
            'lg:col-span-5 flex flex-col gap-4',
            mobileTab === 'panel' ? 'flex' : 'hidden lg:flex',
          ].join(' ')}
        >
          <Card elevated padding="none" className="overflow-hidden">
            {/* Right Panel Tab Header */}
            <div
              role="tablist"
              aria-label="Intelligence panel tabs"
              className="grid grid-cols-3 border-b border-[#232B36] bg-[#12171D]"
            >
              {(
                [
                  { id: 'chat', label: 'AI Chat', icon: MessageSquareText },
                  { id: 'summary', label: 'AI Summary', icon: Sparkles },
                  { id: 'chunks', label: 'Chunks & Export', icon: FileCode2 },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = rightTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setRightTab(tab.id)}
                    className={[
                      'dm-transition flex items-center justify-center gap-1.5 border-b-2 px-3 py-3 text-xs font-medium cursor-pointer',
                      active
                        ? 'border-[#34D399] bg-[#171D25] text-[#34D399]'
                        : 'border-transparent text-[#94A3B8] hover:text-[#F1F5F9]',
                    ].join(' ')}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="p-5">
              {rightTab === 'chat' && (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#232B36] bg-[#0B0E12]/70 px-3.5 py-2.5 text-xs">
                    <div className="flex items-center gap-2 text-[#94A3B8]">
                      <Cpu className="h-3.5 w-3.5 text-[#34D399]" />
                      <span>
                        Workers AI RAG ({chunks.length} chunks, {documentRecord.page_count}p)
                      </span>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      loading={embedLoading}
                      disabled={chunks.length === 0}
                      onClick={() => void handleIndexEmbeddings()}
                    >
                      Index Vectors
                    </Button>
                  </div>

                  {embedStatus && (
                    <div className="rounded-lg border border-[#34D399]/30 bg-[#34D399]/10 px-3 py-2 text-[11px] text-[#34D399]">
                      {embedStatus}
                    </div>
                  )}

                  {chatError && (
                    <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
                      {chatError}
                    </div>
                  )}

                  <div className="flex max-h-80 flex-col gap-3 overflow-y-auto pr-1">
                    {chatMessages.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[#232B36] bg-[#0B0E12]/50 p-4 text-xs text-[#94A3B8]">
                        Ask a question grounded in <span className="text-[#F1F5F9]">{documentRecord.name}</span>.
                        Answers cite exact page numbers so you can jump straight to the source on
                        the left.
                      </div>
                    ) : (
                      chatMessages.map((msg) => (
                        <div
                          key={msg.id}
                          className={[
                            'rounded-xl border p-3 text-xs leading-relaxed',
                            msg.role === 'user'
                              ? 'ml-6 border-[#34D399]/30 bg-[#10B981]/10 text-[#F1F5F9]'
                              : 'mr-2 border-[#232B36] bg-[#0B0E12]/80 text-[#E2E8F0]',
                          ].join(' ')}
                        >
                          <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
                            <span className="font-medium">
                              {msg.role === 'user' ? 'You' : 'DocuMind AI'}
                            </span>
                            {msg.estimatedNeurons != null && (
                              <span className="font-mono text-[10px] text-[#64748B]">
                                ~{msg.estimatedNeurons} Neurons
                              </span>
                            )}
                          </div>
                          <p className="whitespace-pre-wrap">{msg.content}</p>
                          {msg.sources && msg.sources.length > 0 && (
                            <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-[#232B36] pt-2">
                              {msg.sources.map((src) => (
                                <button
                                  key={src.chunkId}
                                  type="button"
                                  onClick={() => {
                                    setLeftViewMode('text');
                                    setMobileTab('document');
                                    goToPage(src.pageNumber);
                                  }}
                                  className="rounded-md border border-[#34D399]/30 bg-[#34D399]/10 px-2 py-0.5 font-mono text-[11px] text-[#34D399] hover:bg-[#34D399]/20 cursor-pointer"
                                >
                                  p.{src.pageNumber} (#{src.chunkIndex})
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  <form onSubmit={(e) => void handleSendDocChat(e)} className="flex flex-col gap-2">
                    <Textarea
                      rows={2}
                      value={chatInput}
                      disabled={chunks.length === 0 || chatLoading}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder="Ask a question about this PDF…"
                      aria-label="Ask a question about this document"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <Link
                        to="/chat"
                        className="text-[11px] font-medium text-[#34D399] hover:underline"
                      >
                        Multi-doc chat →
                      </Link>
                      <Button
                        type="submit"
                        size="sm"
                        loading={chatLoading}
                        disabled={!chatInput.trim() || chunks.length === 0}
                        rightIcon={<Send className="h-3.5 w-3.5" />}
                      >
                        Ask AI
                      </Button>
                    </div>
                  </form>
                </div>
              )}

              {rightTab === 'summary' && (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      loading={summaryLoading}
                      disabled={chunks.length === 0}
                      onClick={() => void handleGenerateSummary(Boolean(documentRecord.summary))}
                      leftIcon={<Sparkles className="h-3.5 w-3.5" />}
                    >
                      {documentRecord.summary ? 'Regenerate Summary' : 'Generate AI Summary'}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      loading={extractLoading}
                      disabled={chunks.length === 0}
                      onClick={() => void handleExtractFields()}
                    >
                      Extract Key Fields
                    </Button>
                  </div>

                  {summaryError && (
                    <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
                      {summaryError}
                    </div>
                  )}

                  {documentRecord.summary ? (
                    <div className="rounded-xl border border-[#232B36] bg-[#0B0E12]/70 p-4">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-[#34D399]">Document Summary</p>
                        {summaryMeta && (
                          <span className="font-mono text-[10px] text-[#94A3B8]">
                            {summaryMeta.cached
                              ? 'Cached (0 Neurons)'
                              : `~${summaryMeta.estimatedNeurons} Neurons`}
                          </span>
                        )}
                      </div>
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#E2E8F0]">
                        {documentRecord.summary}
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-[#232B36] bg-[#0B0E12]/50 p-4 text-xs text-[#94A3B8]">
                      No summary saved yet. Click <strong className="text-[#F1F5F9]">Generate AI Summary</strong>{' '}
                      to summarize with Workers AI and cache the result in Postgres (`0` Neurons on
                      repeat views).
                    </div>
                  )}

                  {extractError && (
                    <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
                      {extractError}
                    </div>
                  )}

                  {extraction && (
                    <div className="rounded-xl border border-[#232B36] bg-[#0B0E12]/70 p-4 text-xs space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#34D399]">Structured Extraction</span>
                        <Badge variant="muted" size="sm">
                          {extraction.documentType}
                        </Badge>
                      </div>
                      {extraction.dates.length > 0 && (
                        <div>
                          <p className="font-medium text-[#94A3B8]">Dates</p>
                          <p className="mt-0.5 text-[#F1F5F9]">{extraction.dates.join(' • ')}</p>
                        </div>
                      )}
                      {extraction.monetaryAmounts.length > 0 && (
                        <div>
                          <p className="font-medium text-[#94A3B8]">Amounts</p>
                          <p className="mt-0.5 font-mono text-[#F1F5F9]">
                            {extraction.monetaryAmounts.join(' • ')}
                          </p>
                        </div>
                      )}
                      {extraction.keyEntities.length > 0 && (
                        <div>
                          <p className="font-medium text-[#94A3B8]">Entities</p>
                          <p className="mt-0.5 text-[#F1F5F9]">
                            {extraction.keyEntities.join(', ')}
                          </p>
                        </div>
                      )}
                      {extraction.actionItems.length > 0 && (
                        <div>
                          <p className="font-medium text-[#94A3B8]">Action Items</p>
                          <ul className="mt-1 list-disc pl-4 space-y-0.5 text-[#E2E8F0]">
                            {extraction.actionItems.map((item) => (
                              <li key={item}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {rightTab === 'chunks' && (
                <div className="flex flex-col gap-4">
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-lg border border-[#232B36] bg-[#0B0E12] p-3">
                      <p className="text-[11px] text-[#94A3B8]">Total Chunks</p>
                      <p className="mt-1 font-mono text-base font-semibold text-[#F1F5F9]">
                        {chunks.length}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[#232B36] bg-[#0B0E12] p-3">
                      <p className="text-[11px] text-[#94A3B8]">Active Page</p>
                      <p className="mt-1 font-mono text-base font-semibold text-[#34D399]">
                        {activePage} / {totalPages}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[#232B36] bg-[#0B0E12] p-3">
                      <p className="text-[11px] text-[#94A3B8]">Total Chars</p>
                      <p className="mt-1 font-mono text-base font-semibold text-[#F1F5F9]">
                        {totalExtractedChars.toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <Button
                    variant="primary"
                    size="sm"
                    fullWidth
                    disabled={chunks.length === 0}
                    onClick={handleExportChunksCsv}
                    leftIcon={<Download className="h-3.5 w-3.5" />}
                  >
                    Export Chunks CSV
                  </Button>

                  <div className="flex flex-col gap-1.5">
                    <p className="text-xs font-medium text-[#94A3B8]">
                      Page {activePage} Chunks JSON Preview
                    </p>
                    <pre className="max-h-72 overflow-auto rounded-xl border border-[#232B36] bg-[#0B0E12] p-3 font-mono text-[11px] leading-relaxed text-[#CBD5E1]">
                      {JSON.stringify(
                        activePageChunks.map((c) => ({
                          page_number: c.page_number,
                          chunk_index: c.chunk_index,
                          content: c.content,
                        })),
                        null,
                        2,
                      )}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
