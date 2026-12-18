import { getSupabaseConfigError, supabase } from '@/lib/supabase';
import type { CitationSource, StructuredExtractionData } from '@/types/documents';

const DEFAULT_WORKER_URL = 'http://127.0.0.1:8787';

export function getWorkerApiBaseUrl(): string {
  const raw = import.meta.env.VITE_API_BASE_URL?.trim();
  return (raw || DEFAULT_WORKER_URL).replace(/\/+$/, '');
}

export class WorkerApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly isOffline: boolean;
  readonly isQuotaExceeded: boolean;

  constructor(
    message: string,
    options: { status?: number; code?: string; isOffline?: boolean } = {},
  ) {
    super(message);
    this.name = 'WorkerApiError';
    this.status = options.status ?? 0;
    this.code = options.code ?? 'WORKER_ERROR';
    this.isOffline = Boolean(options.isOffline);
    this.isQuotaExceeded = this.status === 429 || this.code === 'QUOTA_EXCEEDED';
  }
}

export interface EmbedDocumentResult {
  documentId: string;
  embeddedCount: number;
  skippedAlreadyEmbedded: number;
  totalChunks: number;
  model: string;
  estimatedNeurons: number;
}

export interface SummarizeDocumentResult {
  documentId: string;
  summary: string;
  cached: boolean;
  model: string;
  estimatedNeurons: number;
}

export interface ExtractStructuredResult {
  documentId: string;
  extraction: StructuredExtractionData;
  model: string;
  estimatedNeurons: number;
}

export interface GroundedChatResult {
  conversationId: string;
  userMessageId: string;
  assistantMessageId: string;
  answer: string;
  sources: CitationSource[];
  model: string;
  estimatedNeurons: number;
  retrievalMode: 'vector' | 'lexical-fallback';
  autoEmbeddedChunks: number;
}

export interface WorkerUsageResult {
  neuronsUsedToday: number;
  dailyNeuronsLimit: number;
  remainingNeuronsToday: number;
  requestsToday: number;
  resetAtUtc: string;
  breakdownToday: {
    ai_chat: number;
    ai_summary: number;
    ai_extract: number;
    ai_embed: number;
    ocr_page: number;
  };
}

async function getAccessToken(): Promise<string> {
  if (!supabase) {
    throw new WorkerApiError(
      getSupabaseConfigError() ?? 'Supabase is not configured.',
      { code: 'SUPABASE_NOT_CONFIGURED' },
    );
  }

  const { data, error } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (error || !token) {
    throw new WorkerApiError('Your session has expired. Please sign in again.', {
      status: 401,
      code: 'UNAUTHORIZED',
    });
  }

  return token;
}

async function workerFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const token = await getAccessToken();
  const baseUrl = getWorkerApiBaseUrl();

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new WorkerApiError(
      `Could not reach the Cloudflare Worker API at ${baseUrl}. Start the Worker (` +
        '`npm run dev --workspace=apps/worker`' +
        `) or set VITE_API_BASE_URL to your deployed Worker URL.`,
      { code: 'WORKER_UNREACHABLE', isOffline: true },
    );
  }

  let payload: Record<string, unknown> | null = null;
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const code =
      typeof payload?.error === 'string' ? payload.error : `HTTP_${response.status}`;
    const message =
      typeof payload?.message === 'string'
        ? payload.message
        : `Worker request failed (${response.status}).`;
    throw new WorkerApiError(message, {
      status: response.status,
      code,
    });
  }

  return payload as unknown as T;
}

export function embedDocumentChunks(documentId: string): Promise<EmbedDocumentResult> {
  return workerFetch<EmbedDocumentResult>(
    `/api/documents/${encodeURIComponent(documentId)}/embed`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}

export function summarizeDocument(
  documentId: string,
  force = false,
): Promise<SummarizeDocumentResult> {
  return workerFetch<SummarizeDocumentResult>(
    `/api/documents/${encodeURIComponent(documentId)}/summarize`,
    { method: 'POST', body: JSON.stringify({ force }) },
  );
}

export function extractDocumentStructured(
  documentId: string,
): Promise<ExtractStructuredResult> {
  return workerFetch<ExtractStructuredResult>(
    `/api/documents/${encodeURIComponent(documentId)}/extract`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}

export function sendGroundedChat(params: {
  question: string;
  documentIds?: string[];
  conversationId?: string;
}): Promise<GroundedChatResult> {
  return workerFetch<GroundedChatResult>('/api/chat', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function getWorkerUsage(): Promise<WorkerUsageResult> {
  return workerFetch<WorkerUsageResult>('/api/usage', { method: 'GET' });
}
