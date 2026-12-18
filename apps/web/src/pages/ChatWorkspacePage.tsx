import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ChevronDown,
  Cpu,
  ExternalLink,
  FileText,
  FolderOpen,
  History,
  Loader2,
  MessageSquarePlus,
  MessageSquareText,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Send,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  StatusPill,
  Textarea,
} from '@/components/ui';
import { useAuth } from '@/contexts/AuthContext';
import {
  deleteUserConversation,
  getConversationMessages,
  listUserConversations,
  listUserDocuments,
} from '@/lib/documents-service';
import { sendGroundedChat, WorkerApiError } from '@/lib/worker-api';
import type {
  CitationSource,
  ConversationRecord,
  DocumentRecord,
} from '@/types/documents';

interface UiChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
  sources?: CitationSource[];
  model?: string;
  estimatedNeurons?: number;
}

interface ConversationThread {
  id: string;
  persistedId: string | null;
  title: string;
  updatedLabel: string;
  scopeDocIds: string[];
  hasCustomScope: boolean;
  messages: UiChatMessage[];
  messagesLoaded: boolean;
}

const STARTER_PROMPTS = [
  'Which dates, deadlines, or renewal windows appear across my scoped PDFs?',
  'List all monetary amounts, fees, and reference numbers mentioned in these files.',
  'Summarize the key obligations and action items across the selected documents.',
];

function getDefaultScopeIds(docs: DocumentRecord[]): string[] {
  const readyIds = docs
    .filter((doc) => doc.processing_status === 'ready')
    .map((doc) => doc.id);
  return readyIds.length > 0 ? readyIds : docs.map((doc) => doc.id);
}

function formatTimeLabel(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

function formatDateLabel(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  } catch {
    return iso;
  }
}

function makeDraftThread(docs: DocumentRecord[]): ConversationThread {
  return {
    id: `draft-${Date.now()}`,
    persistedId: null,
    title: 'New Multi-Document Chat',
    updatedLabel: 'Draft',
    scopeDocIds: getDefaultScopeIds(docs),
    hasCustomScope: false,
    messages: [],
    messagesLoaded: true,
  };
}

export default function ChatWorkspacePage() {
  const { user, loading: authLoading } = useAuth();

  const [docs, setDocs] = useState<DocumentRecord[]>([]);
  const [docsLoading, setDocsLoading] = useState(true);
  const [docsError, setDocsError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [threads, setThreads] = useState<ConversationThread[]>(() => [makeDraftThread([])]);
  const [activeThreadId, setActiveThreadId] = useState<string>(() => threads[0].id);
  const [historyOpenDesktop, setHistoryOpenDesktop] = useState(true);
  const [historyOpenMobile, setHistoryOpenMobile] = useState(false);
  const [scopeDropdownOpen, setScopeDropdownOpen] = useState(false);

  const [promptInput, setPromptInput] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [loadingThreadId, setLoadingThreadId] = useState<string | null>(null);

  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user?.id) {
      setDocs([]);
      setDocsLoading(false);
      return;
    }

    let cancelled = false;
    setDocsLoading(true);
    setDocsError(null);

    Promise.all([
      listUserDocuments(user.id),
      listUserConversations(user.id).catch((): ConversationRecord[] => []),
    ])
      .then(([loadedDocs, savedConversations]) => {
        if (cancelled) return;
        setDocs(loadedDocs);
        setDocsLoading(false);

        const defaultIds = getDefaultScopeIds(loadedDocs);
        const mappedSaved: ConversationThread[] = savedConversations.map((conv) => ({
          id: conv.id,
          persistedId: conv.id,
          title: conv.title,
          updatedLabel: formatDateLabel(conv.updated_at),
          scopeDocIds: conv.document_id ? [conv.document_id] : defaultIds,
          hasCustomScope: Boolean(conv.document_id),
          messages: [],
          messagesLoaded: false,
        }));

        const initialDraft = makeDraftThread(loadedDocs);
        const nextThreads = mappedSaved.length > 0 ? [initialDraft, ...mappedSaved] : [initialDraft];
        setThreads(nextThreads);
        setActiveThreadId(initialDraft.id);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message =
          error instanceof Error && error.message
            ? error.message
            : 'Unable to load your document library.';
        setDocsError(message);
        setDocsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authLoading, user?.id, reloadNonce]);

  const activeThread = useMemo(
    () => threads.find((thread) => thread.id === activeThreadId) ?? threads[0],
    [threads, activeThreadId],
  );

  const scopedDocs = useMemo(
    () => docs.filter((doc) => activeThread.scopeDocIds.includes(doc.id)),
    [docs, activeThread.scopeDocIds],
  );

  const allDocsSelected = docs.length > 0 && scopedDocs.length === docs.length;

  const updateThread = useCallback(
    (threadId: string, updater: (thread: ConversationThread) => ConversationThread) => {
      setThreads((prev) => prev.map((t) => (t.id === threadId ? updater(t) : t)));
    },
    [],
  );

  const updateActiveThreadScope = (nextScopeIds: string[]) => {
    updateThread(activeThread.id, (thread) => ({
      ...thread,
      scopeDocIds: nextScopeIds,
      hasCustomScope: true,
    }));
  };

  const toggleDocInScope = (docId: string) => {
    const exists = activeThread.scopeDocIds.includes(docId);
    const next = exists
      ? activeThread.scopeDocIds.filter((id) => id !== docId)
      : [...activeThread.scopeDocIds, docId];
    updateActiveThreadScope(next);
  };

  const handleSelectAllScope = () => {
    updateActiveThreadScope(docs.map((doc) => doc.id));
    setScopeDropdownOpen(false);
  };

  const handleClearScope = () => {
    updateActiveThreadScope([]);
  };

  const handleCreateNewThread = () => {
    const newThread = makeDraftThread(docs);
    setThreads((prev) => [newThread, ...prev]);
    setActiveThreadId(newThread.id);
    setHistoryOpenMobile(false);
    setChatError(null);
    composerRef.current?.focus();
  };

  const handleSelectThread = async (thread: ConversationThread) => {
    setActiveThreadId(thread.id);
    setHistoryOpenMobile(false);
    setChatError(null);

    if (thread.persistedId && !thread.messagesLoaded) {
      setLoadingThreadId(thread.id);
      try {
        const rows = await getConversationMessages(thread.persistedId);
        const mapped: UiChatMessage[] = rows.map((row) => ({
          id: row.id,
          role: row.role,
          content: row.content,
          createdAt: formatTimeLabel(row.created_at),
          sources: row.sources,
        }));
        updateThread(thread.id, (t) => ({
          ...t,
          messages: mapped,
          messagesLoaded: true,
        }));
      } catch (err) {
        setChatError(err instanceof Error ? err.message : 'Failed to load conversation messages.');
      } finally {
        setLoadingThreadId(null);
      }
    }
  };

  const handleDeleteThread = async (thread: ConversationThread) => {
    if (thread.persistedId) {
      try {
        await deleteUserConversation(thread.persistedId);
      } catch (err) {
        setChatError(err instanceof Error ? err.message : 'Failed to delete conversation.');
        return;
      }
    }

    setThreads((prev) => {
      const remaining = prev.filter((item) => item.id !== thread.id);
      if (remaining.length === 0) {
        const fresh = makeDraftThread(docs);
        setActiveThreadId(fresh.id);
        return [fresh];
      }
      if (activeThreadId === thread.id) {
        setActiveThreadId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleStarterPrompt = (prompt: string) => {
    setPromptInput(prompt);
    composerRef.current?.focus();
  };

  const handleSendPrompt = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = promptInput.trim();
    if (!trimmed || sending) return;

    if (scopedDocs.length === 0) {
      setChatError('Select at least one PDF in your scope bar above before asking a question.');
      return;
    }

    setChatError(null);
    setSending(true);
    const targetThreadId = activeThread.id;
    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const optimisticUserId = `msg-u-${Date.now()}`;

    updateThread(targetThreadId, (thread) => ({
      ...thread,
      title:
        thread.messages.length === 0
          ? trimmed.length > 44
            ? `${trimmed.slice(0, 44)}…`
            : trimmed
          : thread.title,
      messages: [
        ...thread.messages,
        { id: optimisticUserId, role: 'user', content: trimmed, createdAt: timestamp },
      ],
    }));
    setPromptInput('');

    try {
      const result = await sendGroundedChat({
        question: trimmed,
        documentIds: scopedDocs.map((d) => d.id),
        conversationId: activeThread.persistedId ?? undefined,
      });

      const replyTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      updateThread(targetThreadId, (thread) => ({
        ...thread,
        id: result.conversationId,
        persistedId: result.conversationId,
        updatedLabel: 'Just now',
        messagesLoaded: true,
        messages: [
          ...thread.messages.filter((m) => m.id !== optimisticUserId),
          {
            id: result.userMessageId,
            role: 'user',
            content: trimmed,
            createdAt: timestamp,
          },
          {
            id: result.assistantMessageId,
            role: 'assistant',
            content: result.answer,
            createdAt: replyTime,
            sources: result.sources,
            model: result.model,
            estimatedNeurons: result.estimatedNeurons,
          },
        ],
      }));
      setActiveThreadId(result.conversationId);
    } catch (err) {
      const message =
        err instanceof WorkerApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to reach Workers AI chat endpoint.';
      setChatError(message);
    } finally {
      setSending(false);
    }
  };

  const renderHistoryList = () => (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-[#232B36] px-3.5 py-3">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-[#34D399]" />
          <span className="text-xs font-semibold text-[#F1F5F9]">Chat History</span>
        </div>
        <Button
          size="sm"
          variant="secondary"
          onClick={handleCreateNewThread}
          leftIcon={<MessageSquarePlus className="h-3.5 w-3.5" />}
        >
          New
        </Button>
      </div>

      <div className="border-b border-[#232B36] bg-[#0B0E12]/60 px-3.5 py-2 text-[11px] text-[#94A3B8]">
        Persisted conversations sync with Supabase (`conversations` &amp; `messages`).
      </div>

      <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
        {threads.map((thread) => {
          const isActive = thread.id === activeThread.id;
          return (
            <div
              key={thread.id}
              className={[
                'dm-transition group flex items-start justify-between gap-2 rounded-xl border p-3',
                isActive
                  ? 'border-[#34D399]/40 bg-[#171D25] text-[#F1F5F9]'
                  : 'border-transparent bg-transparent text-[#94A3B8] hover:border-[#232B36] hover:bg-[#171D25]/60 hover:text-[#F1F5F9]',
              ].join(' ')}
            >
              <button
                type="button"
                onClick={() => void handleSelectThread(thread)}
                className="min-w-0 flex-1 text-left cursor-pointer"
              >
                <p className="line-clamp-2 text-xs font-medium leading-snug">{thread.title}</p>
                <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-[#64748B]">
                  <span>{thread.updatedLabel}</span>
                  <span className="font-mono">{thread.scopeDocIds.length} docs</span>
                </div>
              </button>
              {thread.persistedId && (
                <button
                  type="button"
                  aria-label={`Delete ${thread.title}`}
                  onClick={() => void handleDeleteThread(thread)}
                  className="rounded p-1 text-[#64748B] opacity-70 hover:bg-rose-500/15 hover:text-rose-300 hover:opacity-100 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Top Workers AI Banner */}
      <Card elevated padding="sm" className="border-[#232B36]">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <Cpu className="mt-0.5 h-4 w-4 shrink-0 text-[#34D399]" />
            <div className="text-xs leading-relaxed text-[#94A3B8]">
              <span className="font-medium text-[#F1F5F9]">Multi-Document RAG Workspace:</span>{' '}
              Scope questions across any combination of your PDFs using{' '}
              <code className="text-[#F1F5F9]">pgvector</code> similarity search and Cloudflare
              Workers AI with page-level citations.
            </div>
          </div>
          <StatusPill
            status="ready"
            label="Workers AI RAG"
            className="self-start sm:self-auto"
          />
        </div>
      </Card>

      {/* Mobile History Drawer */}
      {historyOpenMobile && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            aria-hidden="true"
            onClick={() => setHistoryOpenMobile(false)}
            className="fixed inset-0 bg-black/65"
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col border-r border-[#232B36] bg-[#12171D]">
            <div className="flex items-center justify-between border-b border-[#232B36] px-3.5 py-3">
              <span className="text-xs font-semibold text-[#F1F5F9]">Conversations</span>
              <button
                type="button"
                aria-label="Close chat history"
                onClick={() => setHistoryOpenMobile(false)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#232B36] bg-[#171D25] text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">{renderHistoryList()}</div>
          </aside>
        </div>
      )}

      {/* Main Workspace Frame */}
      <div className="flex min-h-[640px] flex-col overflow-hidden rounded-xl border border-[#232B36] bg-[#171D25] dm-surface-shadow lg:flex-row">
        {/* Desktop Collapsible History Sidebar */}
        {historyOpenDesktop && (
          <aside
            aria-label="Conversation history"
            className="hidden w-72 shrink-0 border-r border-[#232B36] bg-[#12171D] lg:flex lg:flex-col"
          >
            {renderHistoryList()}
          </aside>
        )}

        {/* Active Conversation Area */}
        <section className="flex min-w-0 flex-1 flex-col bg-[#0B0E12]/40">
          {/* Conversation Top Bar + Document Scope Selector */}
          <div className="border-b border-[#232B36] bg-[#12171D] px-4 py-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  aria-label="Open chat history drawer"
                  onClick={() => setHistoryOpenMobile(true)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#232B36] bg-[#171D25] text-[#94A3B8] hover:text-[#F1F5F9] lg:hidden cursor-pointer"
                >
                  <History className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label={historyOpenDesktop ? 'Collapse chat history' : 'Expand chat history'}
                  onClick={() => setHistoryOpenDesktop((prev) => !prev)}
                  className="hidden lg:inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#232B36] bg-[#171D25] text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
                >
                  {historyOpenDesktop ? (
                    <PanelLeftClose className="h-4 w-4" />
                  ) : (
                    <PanelLeftOpen className="h-4 w-4" />
                  )}
                </button>
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold text-[#F1F5F9]">
                    {activeThread.title}
                  </h2>
                  <p className="text-[11px] text-[#94A3B8]">
                    {scopedDocs.length} scoped {scopedDocs.length === 1 ? 'document' : 'documents'}{' '}
                    · {activeThread.messages.length} messages
                  </p>
                </div>
              </div>

              {/* Document Scope Selector Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  aria-expanded={scopeDropdownOpen}
                  disabled={docsLoading || docs.length === 0}
                  onClick={() => setScopeDropdownOpen((prev) => !prev)}
                  className="dm-transition inline-flex items-center gap-2 rounded-lg border border-[#232B36] bg-[#171D25] px-3 py-1.5 text-xs font-medium text-[#F1F5F9] hover:border-[#334155] disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
                >
                  {docsLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#34D399]" />
                  ) : (
                    <FolderOpen className="h-3.5 w-3.5 text-[#34D399]" />
                  )}
                  <span>
                    {docsLoading
                      ? 'Loading library…'
                      : docs.length === 0
                        ? 'No uploaded PDFs'
                        : allDocsSelected
                          ? `All Documents (${docs.length})`
                          : `${scopedDocs.length} of ${docs.length} documents`}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-[#94A3B8]" />
                </button>

                {scopeDropdownOpen && docs.length > 0 && (
                  <div className="absolute right-0 z-20 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-[#232B36] bg-[#12171D] p-3 shadow-xl">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#F1F5F9]">
                        Scope Documents
                      </span>
                      <div className="flex items-center gap-2.5 text-[11px]">
                        <button
                          type="button"
                          onClick={handleSelectAllScope}
                          className="text-[#34D399] hover:underline cursor-pointer"
                        >
                          Select all
                        </button>
                        <button
                          type="button"
                          onClick={handleClearScope}
                          className="text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    <div className="max-h-60 space-y-1.5 overflow-y-auto pr-0.5">
                      {docs.map((doc) => {
                        const checked = activeThread.scopeDocIds.includes(doc.id);
                        return (
                          <label
                            key={doc.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-[#232B36] bg-[#171D25]/70 px-2.5 py-2 text-xs cursor-pointer hover:border-[#334155]"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleDocInScope(doc.id)}
                                className="h-3.5 w-3.5 shrink-0 rounded border-[#232B36] accent-[#10B981]"
                              />
                              <span className="truncate text-[#F1F5F9]">{doc.name}</span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {doc.processing_status !== 'ready' && (
                                <Badge variant="warning" size="sm">
                                  {doc.processing_status}
                                </Badge>
                              )}
                              <Badge variant="muted" size="sm">
                                {doc.page_count}p
                              </Badge>
                            </div>
                          </label>
                        );
                      })}
                    </div>

                    <div className="mt-2.5 flex justify-end">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setScopeDropdownOpen(false)}
                      >
                        Done
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Active Document Scope Bar */}
            {docsLoading ? (
              <div className="flex items-center gap-2 text-[11px] text-[#94A3B8]">
                <Loader2 className="h-3 w-3 animate-spin text-[#34D399]" />
                <span>Fetching your uploaded PDFs for document scoping…</span>
              </div>
            ) : docsError ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-300" />
                  <span>{docsError}</span>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setReloadNonce((prev) => prev + 1)}
                  leftIcon={<RefreshCw className="h-3 w-3" />}
                >
                  Retry
                </Button>
              </div>
            ) : docs.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-[#232B36] bg-[#0B0E12]/60 px-3 py-2 text-xs text-[#94A3B8]">
                <span>Your library is empty. Upload a PDF to start grounded AI chat.</span>
                <Link
                  to="/upload"
                  className="inline-flex items-center gap-1.5 font-medium text-[#34D399] hover:underline"
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  <span>Upload PDF</span>
                </Link>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[#64748B]">Active scope:</span>
                {docs.map((doc) => {
                  const isSelected = activeThread.scopeDocIds.includes(doc.id);
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => toggleDocInScope(doc.id)}
                      className={[
                        'dm-transition inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] cursor-pointer',
                        isSelected
                          ? 'border-[#34D399]/35 bg-[#34D399]/10 text-[#F1F5F9]'
                          : 'border-[#232B36] bg-[#171D25]/50 text-[#64748B] hover:text-[#94A3B8]',
                      ].join(' ')}
                    >
                      <FileText className="h-3 w-3 shrink-0 text-[#34D399]" />
                      <span className="max-w-[180px] truncate">{doc.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Message List */}
          <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
            {chatError && (
              <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                <span>{chatError}</span>
              </div>
            )}

            {loadingThreadId === activeThread.id ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <Loader2 className="h-5 w-5 animate-spin text-[#34D399]" />
                <p className="mt-2 text-xs text-[#94A3B8]">Loading saved messages…</p>
              </div>
            ) : activeThread.messages.length === 0 ? (
              docs.length === 0 && !docsLoading && !docsError ? (
                <EmptyState
                  icon={<UploadCloud className="h-5 w-5" />}
                  title="No documents in your library yet"
                  description="Upload a PDF first so you can run pgvector similarity search and grounded Workers AI Q&A with page citations."
                  action={
                    <Link to="/upload">
                      <Button size="sm" variant="primary" leftIcon={<UploadCloud className="h-3.5 w-3.5" />}>
                        Upload your first PDF
                      </Button>
                    </Link>
                  }
                />
              ) : (
                <EmptyState
                  icon={<MessageSquareText className="h-5 w-5" />}
                  title="Ask across your scoped documents"
                  description={`Select any combination of your ${docs.length} uploaded ${docs.length === 1 ? 'PDF' : 'PDFs'} above and ask a question. Answers cite exact document names and page numbers.`}
                />
              )
            ) : (
              activeThread.messages.map((msg) => (
                <div
                  key={msg.id}
                  className={[
                    'rounded-xl border p-4',
                    msg.role === 'user'
                      ? 'ml-auto max-w-2xl border-[#34D399]/30 bg-[#10B981]/10 text-[#F1F5F9]'
                      : 'border-[#232B36] bg-[#12171D] text-[#E2E8F0]',
                  ].join(' ')}
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-[#94A3B8]">
                      {msg.role === 'user' ? 'You' : 'DocuMind AI'}
                    </span>
                    <div className="flex items-center gap-2 font-mono text-[#64748B]">
                      {msg.estimatedNeurons != null && <span>~{msg.estimatedNeurons} Neurons</span>}
                      <span>{msg.createdAt}</span>
                    </div>
                  </div>
                  <p className="whitespace-pre-wrap text-xs leading-relaxed sm:text-sm">
                    {msg.content}
                  </p>
                  {msg.sources && msg.sources.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5 border-t border-[#232B36] pt-2.5">
                      {msg.sources.map((src) => (
                        <Link
                          key={src.chunkId}
                          to={`/documents/${src.documentId}`}
                          title={src.excerpt}
                          className="inline-flex items-center gap-1 rounded-md border border-[#34D399]/30 bg-[#34D399]/10 px-2 py-0.5 font-mono text-[11px] text-[#34D399] hover:bg-[#34D399]/20"
                        >
                          <span className="max-w-[140px] truncate">{src.documentName}</span>
                          <span>· p.{src.pageNumber}</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Starter Prompts & Composer */}
          <div className="border-t border-[#232B36] bg-[#12171D] p-4 space-y-3">
            <div>
              <p className="mb-2 text-[11px] font-medium text-[#94A3B8]">
                Suggested starter prompts:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => handleStarterPrompt(prompt)}
                    className="dm-transition rounded-lg border border-[#232B36] bg-[#171D25] px-2.5 py-1.5 text-left text-[11px] text-[#CBD5E1] hover:border-[#34D399]/40 hover:text-[#F1F5F9] cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={(e) => void handleSendPrompt(e)} className="space-y-2">
              <Textarea
                ref={composerRef}
                rows={2}
                aria-label="Ask across scoped documents"
                disabled={sending || docs.length === 0}
                placeholder={
                  docs.length === 0 && !docsLoading
                    ? 'Upload a PDF to scope documents…'
                    : 'Ask a question grounded in your scoped PDFs…'
                }
                value={promptInput}
                onChange={(event) => setPromptInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void handleSendPrompt(event);
                  }
                }}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#64748B]">
                  Grounded via pgvector + Workers AI (`10,000` Free Neurons/day).
                </span>
                <Button
                  type="submit"
                  size="sm"
                  loading={sending}
                  disabled={!promptInput.trim() || docs.length === 0}
                  rightIcon={<Send className="h-3.5 w-3.5" />}
                >
                  {sending ? 'Thinking…' : 'Send Prompt'}
                </Button>
              </div>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
}
