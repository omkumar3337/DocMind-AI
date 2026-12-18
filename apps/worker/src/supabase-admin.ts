import type { CitationSource } from '@documind/shared';
import { HttpError, type WorkerEnv } from './env';

export interface DbDocumentRow {
  id: string;
  user_id: string;
  name: string;
  page_count: number;
  summary: string | null;
  processing_status: string;
}

export interface DbChunkRow {
  id: string;
  document_id: string;
  user_id: string;
  page_number: number;
  chunk_index: number;
  content: string;
  embedding?: string | null;
}

export interface DbUsageRow {
  action_type: string;
  quantity: number;
  created_at: string;
}

export interface DbMatchChunkRow {
  id: string;
  document_id: string;
  document_name: string;
  page_number: number;
  chunk_index: number;
  content: string;
  similarity: number;
}

export interface DailyUsageTotals {
  neuronsUsedToday: number;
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

const AI_ACTION_TYPES = new Set(['ai_chat', 'ai_summary', 'ai_extract', 'ai_embed', 'ocr_page']);

function getUtcDayBounds(): { startIso: string; resetIso: string } {
  const now = new Date();
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0),
  );
  const reset = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return {
    startIso: start.toISOString(),
    resetIso: reset.toISOString(),
  };
}

async function supabaseAdminFetch<T>(
  env: WorkerEnv,
  pathWithQuery: string,
  init: RequestInit = {},
): Promise<T> {
  const baseUrl = env.SUPABASE_URL.replace(/\/+$/, '');
  const headers = new Headers(init.headers);
  headers.set('apikey', env.SUPABASE_SERVICE_ROLE_KEY);
  if (!env.SUPABASE_SERVICE_ROLE_KEY.startsWith('sb_secret_')) {
    headers.set('Authorization', `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${baseUrl}${pathWithQuery}`, {
    ...init,
    headers,
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new HttpError(
      502,
      'SUPABASE_QUERY_FAILED',
      `Database request failed (${response.status}): ${errorText || response.statusText}`,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  if (!text) {
    return undefined as T;
  }

  return JSON.parse(text) as T;
}

export async function getDailyAiUsage(
  env: WorkerEnv,
  userId: string,
): Promise<DailyUsageTotals> {
  const { startIso, resetIso } = getUtcDayBounds();
  const query = new URLSearchParams({
    select: 'action_type,quantity,created_at',
    user_id: `eq.${userId}`,
    created_at: `gte.${startIso}`,
  });

  const rows = await supabaseAdminFetch<DbUsageRow[]>(
    env,
    `/rest/v1/usage_records?${query.toString()}`,
  );

  const breakdownToday = {
    ai_chat: 0,
    ai_summary: 0,
    ai_extract: 0,
    ai_embed: 0,
    ocr_page: 0,
  };

  let neuronsUsedToday = 0;
  let requestsToday = 0;

  for (const row of rows ?? []) {
    if (!AI_ACTION_TYPES.has(row.action_type)) continue;
    const qty = Number(row.quantity) || 0;
    neuronsUsedToday += qty;
    requestsToday += 1;
    if (row.action_type in breakdownToday) {
      breakdownToday[row.action_type as keyof typeof breakdownToday] += qty;
    }
  }

  return {
    neuronsUsedToday,
    requestsToday,
    resetAtUtc: resetIso,
    breakdownToday,
  };
}

export async function recordAiUsage(
  env: WorkerEnv,
  userId: string,
  actionType: 'ai_summary' | 'ai_chat' | 'ai_extract' | 'ai_embed',
  neurons: number,
): Promise<void> {
  const quantity = Math.max(1, Math.round(neurons));
  await supabaseAdminFetch<unknown>(env, '/rest/v1/usage_records', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      user_id: userId,
      action_type: actionType,
      quantity,
    }),
  });
}

export async function getOwnedDocument(
  env: WorkerEnv,
  userId: string,
  documentId: string,
): Promise<DbDocumentRow> {
  const query = new URLSearchParams({
    select: 'id,user_id,name,page_count,summary,processing_status',
    id: `eq.${documentId}`,
    user_id: `eq.${userId}`,
    limit: '1',
  });

  const rows = await supabaseAdminFetch<DbDocumentRow[]>(
    env,
    `/rest/v1/documents?${query.toString()}`,
  );

  if (!rows || rows.length === 0) {
    throw new HttpError(404, 'DOCUMENT_NOT_FOUND', 'Document not found or access denied.');
  }

  return rows[0];
}

export async function listOwnedDocumentsByIds(
  env: WorkerEnv,
  userId: string,
  documentIds?: string[],
): Promise<DbDocumentRow[]> {
  const query = new URLSearchParams({
    select: 'id,user_id,name,page_count,summary,processing_status',
    user_id: `eq.${userId}`,
    order: 'created_at.desc',
  });

  if (documentIds && documentIds.length > 0) {
    query.set('id', `in.(${documentIds.join(',')})`);
  }

  return (
    (await supabaseAdminFetch<DbDocumentRow[]>(
      env,
      `/rest/v1/documents?${query.toString()}`,
    )) ?? []
  );
}

export async function getOwnedDocumentChunks(
  env: WorkerEnv,
  userId: string,
  documentId: string,
): Promise<DbChunkRow[]> {
  const query = new URLSearchParams({
    select: 'id,document_id,user_id,page_number,chunk_index,content,embedding',
    document_id: `eq.${documentId}`,
    user_id: `eq.${userId}`,
    order: 'page_number.asc,chunk_index.asc',
  });

  return (
    (await supabaseAdminFetch<DbChunkRow[]>(
      env,
      `/rest/v1/document_chunks?${query.toString()}`,
    )) ?? []
  );
}

export async function getUnembeddedChunksForDocuments(
  env: WorkerEnv,
  userId: string,
  documentIds: string[],
  limit = 20,
): Promise<DbChunkRow[]> {
  if (documentIds.length === 0) return [];
  const query = new URLSearchParams({
    select: 'id,document_id,user_id,page_number,chunk_index,content',
    user_id: `eq.${userId}`,
    document_id: `in.(${documentIds.join(',')})`,
    embedding: 'is.null',
    order: 'page_number.asc,chunk_index.asc',
    limit: String(limit),
  });

  return (
    (await supabaseAdminFetch<DbChunkRow[]>(
      env,
      `/rest/v1/document_chunks?${query.toString()}`,
    )) ?? []
  );
}

export async function getChunksForDocumentsFallback(
  env: WorkerEnv,
  userId: string,
  documentIds: string[],
  limit = 40,
): Promise<DbChunkRow[]> {
  if (documentIds.length === 0) return [];
  const query = new URLSearchParams({
    select: 'id,document_id,user_id,page_number,chunk_index,content',
    user_id: `eq.${userId}`,
    document_id: `in.(${documentIds.join(',')})`,
    order: 'page_number.asc,chunk_index.asc',
    limit: String(limit),
  });

  return (
    (await supabaseAdminFetch<DbChunkRow[]>(
      env,
      `/rest/v1/document_chunks?${query.toString()}`,
    )) ?? []
  );
}

export async function saveChunkEmbedding(
  env: WorkerEnv,
  userId: string,
  chunkId: string,
  embedding: number[],
): Promise<void> {
  const query = new URLSearchParams({
    id: `eq.${chunkId}`,
    user_id: `eq.${userId}`,
  });

  await supabaseAdminFetch<unknown>(
    env,
    `/rest/v1/document_chunks?${query.toString()}`,
    {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        embedding: JSON.stringify(embedding),
      }),
    },
  );
}

export async function saveDocumentSummary(
  env: WorkerEnv,
  userId: string,
  documentId: string,
  summary: string,
): Promise<void> {
  const query = new URLSearchParams({
    id: `eq.${documentId}`,
    user_id: `eq.${userId}`,
  });

  await supabaseAdminFetch<unknown>(env, `/rest/v1/documents?${query.toString()}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ summary }),
  });
}

export async function matchDocumentChunksRpc(
  env: WorkerEnv,
  userId: string,
  queryEmbedding: number[],
  documentIds: string[] | null,
  matchCount = 6,
  similarityThreshold = 0.25,
): Promise<DbMatchChunkRow[]> {
  return (
    (await supabaseAdminFetch<DbMatchChunkRow[]>(
      env,
      '/rest/v1/rpc/match_document_chunks',
      {
        method: 'POST',
        body: JSON.stringify({
          p_query_embedding: JSON.stringify(queryEmbedding),
          p_user_id: userId,
          p_document_ids: documentIds && documentIds.length > 0 ? documentIds : null,
          p_match_count: matchCount,
          p_similarity_threshold: similarityThreshold,
        }),
      },
    )) ?? []
  );
}

export async function ensureConversation(
  env: WorkerEnv,
  userId: string,
  conversationId: string | undefined,
  documentId: string | null,
  title: string,
): Promise<string> {
  if (conversationId) {
    const query = new URLSearchParams({
      select: 'id',
      id: `eq.${conversationId}`,
      user_id: `eq.${userId}`,
      limit: '1',
    });
    const existing = await supabaseAdminFetch<Array<{ id: string }>>(
      env,
      `/rest/v1/conversations?${query.toString()}`,
    );
    if (!existing || existing.length === 0) {
      throw new HttpError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found.');
    }
    return existing[0].id;
  }

  const created = await supabaseAdminFetch<Array<{ id: string }>>(
    env,
    '/rest/v1/conversations',
    {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        user_id: userId,
        document_id: documentId,
        title: title.trim().slice(0, 80) || 'New conversation',
      }),
    },
  );

  if (!created || created.length === 0) {
    throw new HttpError(500, 'CONVERSATION_CREATE_FAILED', 'Failed to create conversation.');
  }

  return created[0].id;
}

export async function getRecentMessages(
  env: WorkerEnv,
  userId: string,
  conversationId: string,
  limit = 6,
): Promise<Array<{ role: 'user' | 'assistant' | 'system'; content: string }>> {
  const query = new URLSearchParams({
    select: 'role,content',
    conversation_id: `eq.${conversationId}`,
    user_id: `eq.${userId}`,
    order: 'created_at.desc',
    limit: String(limit),
  });

  const rows =
    (await supabaseAdminFetch<Array<{ role: 'user' | 'assistant' | 'system'; content: string }>>(
      env,
      `/rest/v1/messages?${query.toString()}`,
    )) ?? [];

  return rows.reverse();
}

export async function insertChatMessage(
  env: WorkerEnv,
  userId: string,
  conversationId: string,
  role: 'user' | 'assistant' | 'system',
  content: string,
  sources: CitationSource[] = [],
): Promise<string> {
  const inserted = await supabaseAdminFetch<Array<{ id: string }>>(
    env,
    '/rest/v1/messages',
    {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        conversation_id: conversationId,
        user_id: userId,
        role,
        content,
        sources,
      }),
    },
  );

  if (!inserted || inserted.length === 0) {
    throw new HttpError(500, 'MESSAGE_INSERT_FAILED', 'Failed to persist chat message.');
  }

  return inserted[0].id;
}
