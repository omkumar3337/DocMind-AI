import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Files,
  HardDrive,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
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
} from '@/components/ui';
import type { StatusTone } from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';
import { deleteUserDocument, listUserDocuments } from '@/lib/documents-service';
import type { DocumentProcessingStatus, DocumentRecord } from '@/types/documents';

type SortField = 'created_at' | 'name' | 'size_bytes' | 'page_count';
type SortDirection = 'asc' | 'desc';
type StatusFilter = 'all' | DocumentProcessingStatus;

const ITEMS_PER_PAGE = 10;

const STATUS_FILTER_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'All statuses' },
  { value: 'ready', label: 'Ready' },
  { value: 'processing', label: 'Processing' },
  { value: 'queued', label: 'Queued' },
  { value: 'error', label: 'Error' },
];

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

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function escapeCsvCell(rawValue: string | number | null | undefined): string {
  const stringified = rawValue == null ? '' : String(rawValue);
  // Guard spreadsheet formula prefixes while keeping RFC-4180 quoting clean.
  const neutralized = /^[=+\-@\t\r]/.test(stringified) ? `'${stringified}` : stringified;
  const escaped = neutralized.replace(/"/g, '""');
  return `"${escaped}"`;
}

function buildDocumentsCsv(documents: DocumentRecord[]): string {
  const headers = [
    'id',
    'name',
    'processing_status',
    'page_count',
    'size_bytes',
    'mime_type',
    'created_at',
    'updated_at',
    'storage_path',
  ];
  const rows = documents.map((doc) =>
    [
      escapeCsvCell(doc.id),
      escapeCsvCell(doc.name),
      escapeCsvCell(doc.processing_status),
      escapeCsvCell(doc.page_count),
      escapeCsvCell(doc.size_bytes),
      escapeCsvCell(doc.mime_type),
      escapeCsvCell(doc.created_at),
      escapeCsvCell(doc.updated_at),
      escapeCsvCell(doc.storage_path),
    ].join(','),
  );
  return [headers.map((h) => escapeCsvCell(h)).join(','), ...rows].join('\r\n');
}

function mapStatusToTone(status: DocumentProcessingStatus): StatusTone {
  return status;
}

export default function DocumentsPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialQuery = searchParams.get('q') ?? '';
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortField, setSortField] = useState<SortField>('created_at');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [currentPage, setCurrentPage] = useState(1);

  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState<DocumentRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Sync URL ?q= parameter back into local state when navigated from Dashboard
  useEffect(() => {
    const paramQ = searchParams.get('q') ?? '';
    setSearchQuery(paramQ);
    setCurrentPage(1);
  }, [searchParams]);

  const loadDocuments = useCallback(async () => {
    if (!user?.id) {
      setDocuments([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadError(null);
    try {
      const loaded = await listUserDocuments(user.id);
      setDocuments(loaded);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load your documents.';
      setLoadError(message);
    } finally {
      setIsLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const handleSearchChange = (nextValue: string) => {
    setSearchQuery(nextValue);
    setCurrentPage(1);
    const trimmed = nextValue.trim();
    if (trimmed) {
      setSearchParams({ q: nextValue }, { replace: true });
    } else if (searchParams.has('q')) {
      setSearchParams({}, { replace: true });
    }
  };

  const handleSortToggle = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection(field === 'name' ? 'asc' : 'desc');
    }
    setCurrentPage(1);
  };

  const filteredAndSortedDocs = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    const filtered = documents.filter((doc) => {
      if (statusFilter !== 'all' && doc.processing_status !== statusFilter) {
        return false;
      }
      if (!normalizedQuery) return true;
      return (
        doc.name.toLowerCase().includes(normalizedQuery) ||
        doc.id.toLowerCase().includes(normalizedQuery)
      );
    });

    const sorted = [...filtered].sort((a, b) => {
      let comparison = 0;
      switch (sortField) {
        case 'name':
          comparison = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
          break;
        case 'size_bytes':
          comparison = a.size_bytes - b.size_bytes;
          break;
        case 'page_count':
          comparison = a.page_count - b.page_count;
          break;
        case 'created_at':
        default:
          comparison = Date.parse(a.created_at) - Date.parse(b.created_at);
          break;
      }
      return sortDirection === 'asc' ? comparison : -comparison;
    });

    return sorted;
  }, [documents, searchQuery, sortDirection, sortField, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSortedDocs.length / ITEMS_PER_PAGE));
  const safeCurrentPage = Math.min(currentPage, totalPages);

  const paginatedDocs = useMemo(() => {
    const start = (safeCurrentPage - 1) * ITEMS_PER_PAGE;
    return filteredAndSortedDocs.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredAndSortedDocs, safeCurrentPage]);

  const selectedDoc = useMemo(
    () => documents.find((doc) => doc.id === selectedDocId) ?? null,
    [documents, selectedDocId],
  );

  const totalSizeBytes = useMemo(
    () => documents.reduce((sum, doc) => sum + (Number(doc.size_bytes) || 0), 0),
    [documents],
  );

  const handleExportCsv = () => {
    if (filteredAndSortedDocs.length === 0) return;
    const csvContent = buildDocumentsCsv(filteredAndSortedDocs);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `documind-library-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  };

  const handleOpenDeleteConfirm = (doc: DocumentRecord) => {
    setDeleteError(null);
    setConfirmDeleteDoc(doc);
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteDoc) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await deleteUserDocument(confirmDeleteDoc.id, confirmDeleteDoc.storage_path);
      setDocuments((prev) => prev.filter((item) => item.id !== confirmDeleteDoc.id));
      if (selectedDocId === confirmDeleteDoc.id) {
        setSelectedDocId(null);
      }
      setConfirmDeleteDoc(null);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to delete document from storage and database.';
      setDeleteError(message);
    } finally {
      setIsDeleting(false);
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="h-3.5 w-3.5 text-[#64748B]" />;
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-[#34D399]" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-[#34D399]" />
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Header & Summary Strip */}
      <Card elevated padding="sm" className="border-[#232B36]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]">
              <Files className="h-4 w-4" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[#F1F5F9]">Document Library</h2>
                <Badge variant="accent" size="sm">
                  {documents.length} {documents.length === 1 ? 'PDF' : 'PDFs'}
                </Badge>
                <Badge variant="muted" size="sm">
                  <HardDrive className="h-3 w-3" />
                  {formatBytes(totalSizeBytes)}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-[#94A3B8]">
                Private PDFs stored in Supabase Storage with page-bounded text chunks ready for
                inspection and Phase 4 AI search.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadDocuments()}
              disabled={isLoading}
              leftIcon={
                <RefreshCw className={['h-3.5 w-3.5', isLoading ? 'animate-spin' : ''].join(' ')} />
              }
            >
              Refresh
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleExportCsv}
              disabled={filteredAndSortedDocs.length === 0}
              leftIcon={<Download className="h-3.5 w-3.5" />}
            >
              Export CSV
            </Button>
            <Link to="/upload">
              <Button variant="primary" size="sm" leftIcon={<UploadCloud className="h-3.5 w-3.5" />}>
                Upload PDF
              </Button>
            </Link>
          </div>
        </div>
      </Card>

      {/* Search, Status Filter & Sort Bar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
          <div className="w-full sm:max-w-sm">
            <Input
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Filter by filename or ID…"
              aria-label="Filter documents"
              leftIcon={<Search className="h-4 w-4" />}
              rightElement={
                searchQuery ? (
                  <button
                    type="button"
                    onClick={() => handleSearchChange('')}
                    aria-label="Clear search"
                    className="rounded p-0.5 text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : undefined
              }
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Status filter">
            {STATUS_FILTER_OPTIONS.map((option) => {
              const active = statusFilter === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    setStatusFilter(option.value);
                    setCurrentPage(1);
                  }}
                  className={[
                    'dm-transition rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer',
                    active
                      ? 'border-[#34D399]/50 bg-[#34D399]/12 text-[#34D399]'
                      : 'border-[#232B36] bg-[#12171D] text-[#94A3B8] hover:border-[#334155] hover:text-[#F1F5F9]',
                  ].join(' ')}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-[#94A3B8] mr-1">Sort:</span>
          {(
            [
              { field: 'created_at', label: 'Date' },
              { field: 'name', label: 'Name' },
              { field: 'size_bytes', label: 'Size' },
              { field: 'page_count', label: 'Pages' },
            ] as const
          ).map((item) => (
            <button
              key={item.field}
              type="button"
              onClick={() => handleSortToggle(item.field)}
              className={[
                'dm-transition inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer',
                sortField === item.field
                  ? 'border-[#34D399]/40 bg-[#171D25] text-[#F1F5F9]'
                  : 'border-[#232B36] bg-[#12171D] text-[#94A3B8] hover:text-[#F1F5F9]',
              ].join(' ')}
            >
              <span>{item.label}</span>
              {renderSortIcon(item.field)}
            </button>
          ))}
        </div>
      </div>

      {/* Error State */}
      {loadError && (
        <Card className="border-rose-500/35 bg-rose-500/5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div className="text-xs">
                <p className="font-semibold text-[#F1F5F9]">Unable to load documents</p>
                <p className="mt-0.5 text-rose-200/90">{loadError}</p>
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadDocuments()}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              Retry
            </Button>
          </div>
        </Card>
      )}

      {/* Loading State */}
      {isLoading ? (
        <Card className="py-14">
          <div className="flex flex-col items-center justify-center gap-3 text-center">
            <Loader2 className="h-6 w-6 animate-spin text-[#34D399]" />
            <p className="text-xs font-mono text-[#94A3B8]">Loading your private PDF library…</p>
          </div>
        </Card>
      ) : documents.length === 0 && !loadError ? (
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title="No PDFs uploaded yet"
          description="Upload your first PDF to extract page-bounded text, store it securely in private Supabase Storage, and explore it in the Document Workspace."
          action={
            <Link to="/upload">
              <Button variant="primary" size="md" leftIcon={<UploadCloud className="h-4 w-4" />}>
                Upload Your First PDF
              </Button>
            </Link>
          }
        />
      ) : filteredAndSortedDocs.length === 0 ? (
        <EmptyState
          icon={<Search className="h-5 w-5" />}
          title="No matching documents"
          description="Try adjusting your search query or status filter to view other documents in your library."
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                handleSearchChange('');
                setStatusFilter('all');
              }}
            >
              Reset Filters
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Document List Table / Cards */}
          <div className={selectedDoc ? 'lg:col-span-8' : 'lg:col-span-12'}>
            <Card padding="none" className="overflow-hidden">
              <div className="divide-y divide-[#232B36]">
                {paginatedDocs.map((doc) => {
                  const isSelected = doc.id === selectedDocId;
                  return (
                    <div
                      key={doc.id}
                      className={[
                        'dm-transition flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between',
                        isSelected ? 'bg-[#1B232E]' : 'hover:bg-[#171D25]/80',
                      ].join(' ')}
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#232B36] bg-[#12171D] text-[#34D399]">
                          <FileText className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              to={`/documents/${doc.id}`}
                              className="truncate text-sm font-semibold text-[#F1F5F9] hover:text-[#34D399]"
                            >
                              {doc.name}
                            </Link>
                            <StatusPill status={mapStatusToTone(doc.processing_status)} />
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#94A3B8]">
                            <span className="font-mono">{doc.page_count} pages</span>
                            <span>•</span>
                            <span className="font-mono">{formatBytes(doc.size_bytes)}</span>
                            <span>•</span>
                            <span>Uploaded {formatDate(doc.created_at)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Button
                          variant={isSelected ? 'secondary' : 'ghost'}
                          size="sm"
                          onClick={() => setSelectedDocId(isSelected ? null : doc.id)}
                        >
                          {isSelected ? 'Hide Details' : 'Details'}
                        </Button>
                        <Link to={`/documents/${doc.id}`}>
                          <Button
                            variant="outline"
                            size="sm"
                            rightIcon={<ExternalLink className="h-3.5 w-3.5" />}
                          >
                            Open
                          </Button>
                        </Link>
                        <Button
                          variant="danger"
                          size="sm"
                          aria-label={`Delete ${doc.name}`}
                          onClick={() => handleOpenDeleteConfirm(doc)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pagination Footer */}
              <div className="flex flex-col gap-2 border-t border-[#232B36] bg-[#12171D] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-[#94A3B8]">
                  Showing{' '}
                  <span className="font-mono text-[#F1F5F9]">
                    {(safeCurrentPage - 1) * ITEMS_PER_PAGE + 1}–
                    {Math.min(safeCurrentPage * ITEMS_PER_PAGE, filteredAndSortedDocs.length)}
                  </span>{' '}
                  of{' '}
                  <span className="font-mono text-[#F1F5F9]">{filteredAndSortedDocs.length}</span>{' '}
                  documents
                </p>

                {totalPages > 1 && (
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={safeCurrentPage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}
                    >
                      Previous
                    </Button>
                    <span className="text-xs font-mono text-[#94A3B8]">
                      Page {safeCurrentPage} / {totalPages}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={safeCurrentPage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      rightIcon={<ChevronRight className="h-3.5 w-3.5" />}
                    >
                      Next
                    </Button>
                  </div>
                )}
              </div>
            </Card>
          </div>

          {/* Details Drawer */}
          {selectedDoc && (
            <aside aria-label="Document details" className="lg:col-span-4">
              <Card elevated className="sticky top-6">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-mono uppercase tracking-wider text-[#34D399]">
                      Document Details
                    </p>
                    <h3 className="mt-1 truncate text-sm font-semibold text-[#F1F5F9]">
                      {selectedDoc.name}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedDocId(null)}
                    aria-label="Close document details"
                    className="rounded-lg p-1 text-[#94A3B8] hover:bg-[#171D25] hover:text-[#F1F5F9] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-4 flex flex-col gap-2.5 border-t border-[#232B36] pt-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#94A3B8]">Status</span>
                    <StatusPill status={mapStatusToTone(selectedDoc.processing_status)} />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#94A3B8]">Pages</span>
                    <span className="font-mono text-[#F1F5F9]">{selectedDoc.page_count}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#94A3B8]">File Size</span>
                    <span className="font-mono text-[#F1F5F9]">
                      {formatBytes(selectedDoc.size_bytes)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#94A3B8]">Uploaded</span>
                    <span className="text-[#F1F5F9]">{formatDateTime(selectedDoc.created_at)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#94A3B8]">Updated</span>
                    <span className="text-[#F1F5F9]">{formatDateTime(selectedDoc.updated_at)}</span>
                  </div>
                  <div className="flex flex-col gap-1 pt-1">
                    <span className="text-[#94A3B8]">Storage Object Key</span>
                    <code className="break-all rounded-md border border-[#232B36] bg-[#0B0E12] px-2.5 py-1.5 font-mono text-[11px] text-[#94A3B8]">
                      {selectedDoc.storage_path}
                    </code>
                  </div>
                  {selectedDoc.extracted_text && (
                    <div className="flex flex-col gap-1 pt-1">
                      <span className="text-[#94A3B8]">Text Excerpt</span>
                      <p className="line-clamp-4 rounded-md border border-[#232B36] bg-[#0B0E12] p-2.5 text-[11px] leading-relaxed text-[#CBD5E1]">
                        {selectedDoc.extracted_text}
                      </p>
                    </div>
                  )}
                </div>

                <div className="mt-5 flex flex-col gap-2 border-t border-[#232B36] pt-4">
                  <Link to={`/documents/${selectedDoc.id}`}>
                    <Button
                      variant="primary"
                      size="sm"
                      fullWidth
                      rightIcon={<ExternalLink className="h-3.5 w-3.5" />}
                    >
                      Open Document Workspace
                    </Button>
                  </Link>
                  <Button
                    variant="danger"
                    size="sm"
                    fullWidth
                    leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                    onClick={() => handleOpenDeleteConfirm(selectedDoc)}
                  >
                    Delete Document
                  </Button>
                </div>
              </Card>
            </aside>
          )}
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteDoc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-doc-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <Card elevated className="w-full max-w-md border-rose-500/35">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-rose-500/35 bg-rose-500/15 text-rose-400">
                  <Trash2 className="h-4 w-4" />
                </span>
                <div>
                  <h3 id="delete-doc-title" className="text-sm font-semibold text-[#F1F5F9]">
                    Delete Document Permanently?
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                    This removes <span className="font-medium text-[#F1F5F9]">{confirmDeleteDoc.name}</span>{' '}
                    from private Supabase Storage and cascades deletion to its{' '}
                    <code className="text-[#F1F5F9]">document_chunks</code> and conversations. This
                    action cannot be undone.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setConfirmDeleteDoc(null)}
                aria-label="Cancel delete"
                className="rounded-lg p-1 text-[#94A3B8] hover:text-[#F1F5F9] disabled:opacity-50 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {deleteError && (
              <div className="mt-4 rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
                {deleteError}
              </div>
            )}

            <div className="mt-5 flex items-center justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={isDeleting}
                onClick={() => setConfirmDeleteDoc(null)}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                loading={isDeleting}
                onClick={() => void handleConfirmDelete()}
                leftIcon={<Trash2 className="h-3.5 w-3.5" />}
              >
                {isDeleting ? 'Deleting…' : 'Delete Forever'}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
