import {
  DAILY_NEURONS_FREE_LIMIT,
  WORKERS_AI_MODELS,
  type CitationSource,
  type EmbedDocumentResponse,
  type ExtractStructuredResponse,
  type GroundedChatRequest,
  type GroundedChatResponse,
  type SummarizeDocumentResponse,
  type WorkerUsageResponse,
} from '@documind/shared';
import { runEmbeddings, runStructuredJsonExtraction, runTextGeneration } from './ai';
import { authenticateRequest } from './auth';
import { buildCorsHeaders, jsonResponse } from './cors';
import { HttpError, assertValidUuid, getDailyNeuronsLimit, type WorkerEnv } from './env';
import {
  buildGroundedChatMessages,
  buildStructuredExtractionMessages,
  buildSummaryMessages,
  lexicalScoreChunks,
  type PromptChunk,
} from './prompts';
import {
  ensureConversation,
  getChunksForDocumentsFallback,
  getDailyAiUsage,
  getOwnedDocument,
  getOwnedDocumentChunks,
  getRecentMessages,
  getUnembeddedChunksForDocuments,
  insertChatMessage,
  listOwnedDocumentsByIds,
  matchDocumentChunksRpc,
  recordAiUsage,
  saveChunkEmbedding,
  saveDocumentSummary,
} from './supabase-admin';

const EMBED_BATCH_SIZE = 10;
const AUTO_EMBED_ON_CHAT_LIMIT = 15;

async function assertWithinDailyNeuronQuota(
  env: WorkerEnv,
  userId: string,
): Promise<{ neuronsUsedToday: number; dailyLimit: number; resetAtUtc: string }> {
  const dailyLimit = getDailyNeuronsLimit(env, DAILY_NEURONS_FREE_LIMIT);
  const usage = await getDailyAiUsage(env, userId);

  if (usage.neuronsUsedToday >= dailyLimit) {
    throw new HttpError(
      429,
      'QUOTA_EXCEEDED',
      `Daily Free-Beta AI quota reached (${usage.neuronsUsedToday} / ${dailyLimit} Neurons). Requests pause gracefully until ${usage.resetAtUtc}.`,
      {
        neuronsUsedToday: usage.neuronsUsedToday,
        dailyNeuronsLimit: dailyLimit,
        resetAtUtc: usage.resetAtUtc,
      },
    );
  }

  return {
    neuronsUsedToday: usage.neuronsUsedToday,
    dailyLimit,
    resetAtUtc: usage.resetAtUtc,
  };
}

async function parseJsonBody<T>(request: Request): Promise<T> {
  try {
    const text = await request.text();
    if (!text.trim()) return {} as T;
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  }
}

async function handleEmbedDocument(
  request: Request,
  env: WorkerEnv,
  userId: string,
  rawDocId: string,
): Promise<Response> {
  const documentId = assertValidUuid(rawDocId, 'documentId');
  await assertWithinDailyNeuronQuota(env, userId);
  await getOwnedDocument(env, userId, documentId);

  const chunks = await getOwnedDocumentChunks(env, userId, documentId);
  const missing = chunks.filter((c) => !c.embedding);

  if (missing.length === 0) {
    const response: EmbedDocumentResponse = {
      documentId,
      embeddedCount: 0,
      skippedAlreadyEmbedded: chunks.length,
      totalChunks: chunks.length,
      model: WORKERS_AI_MODELS.embeddings,
      estimatedNeurons: 0,
    };
    return jsonResponse(response, 200, request, env);
  }

  // Respect Cloudflare Free 50-subrequest limit by capping per-call updates cleanly
  const toProcess = missing.slice(0, 25);
  let totalNeurons = 0;

  for (let offset = 0; offset < toProcess.length; offset += EMBED_BATCH_SIZE) {
    const batch = toProcess.slice(offset, offset + EMBED_BATCH_SIZE);
    const { vectors, estimatedNeurons } = await runEmbeddings(
      env,
      batch.map((c) => c.content),
    );
    totalNeurons += estimatedNeurons;

    await Promise.all(
      batch.map((chunk, idx) => saveChunkEmbedding(env, userId, chunk.id, vectors[idx])),
    );
  }

  await recordAiUsage(env, userId, 'ai_embed', totalNeurons);

  const response: EmbedDocumentResponse = {
    documentId,
    embeddedCount: toProcess.length,
    skippedAlreadyEmbedded: chunks.length - missing.length,
    totalChunks: chunks.length,
    model: WORKERS_AI_MODELS.embeddings,
    estimatedNeurons: totalNeurons,
  };
  return jsonResponse(response, 200, request, env);
}

async function handleSummarizeDocument(
  request: Request,
  env: WorkerEnv,
  userId: string,
  rawDocId: string,
): Promise<Response> {
  const documentId = assertValidUuid(rawDocId, 'documentId');
  const body = await parseJsonBody<{ force?: boolean }>(request);
  const doc = await getOwnedDocument(env, userId, documentId);

  if (doc.summary && !body.force) {
    const cachedResponse: SummarizeDocumentResponse = {
      documentId,
      summary: doc.summary,
      cached: true,
      model: 'cached-postgres',
      estimatedNeurons: 0,
    };
    return jsonResponse(cachedResponse, 200, request, env);
  }

  const quota = await assertWithinDailyNeuronQuota(env, userId);
  const chunks = await getOwnedDocumentChunks(env, userId, documentId);
  if (chunks.length === 0) {
    throw new HttpError(
      400,
      'NO_EXTRACTED_CHUNKS',
      'This document has no extracted text chunks to summarize.',
    );
  }

  const messages = buildSummaryMessages(
    doc.name,
    chunks.map((c) => ({ pageNumber: c.page_number, content: c.content })),
  );

  const generated = await runTextGeneration(env, messages, quota.neuronsUsedToday, 450);
  await saveDocumentSummary(env, userId, documentId, generated.text);
  await recordAiUsage(env, userId, 'ai_summary', generated.estimatedNeurons);

  const response: SummarizeDocumentResponse = {
    documentId,
    summary: generated.text,
    cached: false,
    model: generated.model,
    estimatedNeurons: generated.estimatedNeurons,
  };
  return jsonResponse(response, 200, request, env);
}

async function handleExtractStructured(
  request: Request,
  env: WorkerEnv,
  userId: string,
  rawDocId: string,
): Promise<Response> {
  const documentId = assertValidUuid(rawDocId, 'documentId');
  await assertWithinDailyNeuronQuota(env, userId);

  const doc = await getOwnedDocument(env, userId, documentId);
  const chunks = await getOwnedDocumentChunks(env, userId, documentId);
  if (chunks.length === 0) {
    throw new HttpError(
      400,
      'NO_EXTRACTED_CHUNKS',
      'This document has no extracted text chunks for structured extraction.',
    );
  }

  const messages = buildStructuredExtractionMessages(
    doc.name,
    chunks.map((c) => ({ pageNumber: c.page_number, content: c.content })),
  );
  const result = await runStructuredJsonExtraction(env, messages);
  await recordAiUsage(env, userId, 'ai_extract', result.estimatedNeurons);

  const response: ExtractStructuredResponse = {
    documentId,
    extraction: result.extraction,
    model: result.model,
    estimatedNeurons: result.estimatedNeurons,
  };
  return jsonResponse(response, 200, request, env);
}

async function handleGroundedChat(
  request: Request,
  env: WorkerEnv,
  userId: string,
): Promise<Response> {
  const body = await parseJsonBody<GroundedChatRequest>(request);
  const question = typeof body.question === 'string' ? body.question.trim() : '';
  if (!question) {
    throw new HttpError(400, 'EMPTY_QUESTION', 'A non-empty question is required.');
  }
  if (question.length > 2000) {
    throw new HttpError(400, 'QUESTION_TOO_LONG', 'Question must be 2,000 characters or fewer.');
  }

  const quota = await assertWithinDailyNeuronQuota(env, userId);

  const requestedDocIds = Array.isArray(body.documentIds)
    ? Array.from(new Set(body.documentIds.map((id) => assertValidUuid(id, 'documentId'))))
    : undefined;

  const ownedDocs = await listOwnedDocumentsByIds(env, userId, requestedDocIds);
  if (ownedDocs.length === 0) {
    throw new HttpError(
      404,
      'NO_SCOPED_DOCUMENTS',
      'No accessible documents found for the requested chat scope.',
    );
  }

  const scopedDocIds = ownedDocs.map((d) => d.id);
  const docNameById = new Map(ownedDocs.map((d) => [d.id, d.name]));

  // Auto-embed up to AUTO_EMBED_ON_CHAT_LIMIT unembedded chunks so new PDFs work immediately
  let autoEmbeddedChunks = 0;
  let embedNeurons = 0;
  const unembedded = await getUnembeddedChunksForDocuments(
    env,
    userId,
    scopedDocIds,
    AUTO_EMBED_ON_CHAT_LIMIT,
  );

  if (unembedded.length > 0) {
    const { vectors, estimatedNeurons } = await runEmbeddings(
      env,
      unembedded.map((c) => c.content),
    );
    embedNeurons += estimatedNeurons;
    autoEmbeddedChunks = unembedded.length;
    await Promise.all(
      unembedded.map((chunk, idx) => saveChunkEmbedding(env, userId, chunk.id, vectors[idx])),
    );
  }

  // Embed user question and retrieve matching chunks via pgvector RPC
  const { vectors: questionVectors, estimatedNeurons: queryEmbedNeurons } = await runEmbeddings(
    env,
    [question],
  );
  embedNeurons += queryEmbedNeurons;

  let matched = await matchDocumentChunksRpc(
    env,
    userId,
    questionVectors[0],
    scopedDocIds,
    6,
    0.2,
  );

  let retrievalMode: 'vector' | 'lexical-fallback' = 'vector';
  let promptChunks: PromptChunk[] = matched.map((row) => ({
    id: row.id,
    documentId: row.document_id,
    documentName: row.document_name,
    pageNumber: row.page_number,
    chunkIndex: row.chunk_index,
    content: row.content,
    similarity: Number(row.similarity) || 0,
  }));

  if (promptChunks.length === 0) {
    retrievalMode = 'lexical-fallback';
    const rawFallback = await getChunksForDocumentsFallback(env, userId, scopedDocIds, 40);
    if (rawFallback.length === 0) {
      throw new HttpError(
        400,
        'NO_EXTRACTED_CHUNKS',
        'None of the selected documents contain extracted text chunks yet.',
      );
    }
    promptChunks = lexicalScoreChunks(
      question,
      rawFallback.map((c) => ({
        id: c.id,
        documentId: c.document_id,
        documentName: docNameById.get(c.document_id) ?? 'Document.pdf',
        pageNumber: c.page_number,
        chunkIndex: c.chunk_index,
        content: c.content,
      })),
      6,
    );
  }

  const singleDocId = scopedDocIds.length === 1 ? scopedDocIds[0] : null;
  const conversationIdParam = body.conversationId
    ? assertValidUuid(body.conversationId, 'conversationId')
    : undefined;

  const conversationId = await ensureConversation(
    env,
    userId,
    conversationIdParam,
    singleDocId,
    question.slice(0, 60),
  );

  const recentHistory = conversationIdParam
    ? await getRecentMessages(env, userId, conversationId, 4)
    : [];

  const chatMessages = buildGroundedChatMessages(question, promptChunks, recentHistory);
  const generated = await runTextGeneration(
    env,
    chatMessages,
    quota.neuronsUsedToday + embedNeurons,
    450,
  );

  const sources: CitationSource[] = promptChunks.map((chunk) => ({
    chunkId: chunk.id,
    documentId: chunk.documentId,
    documentName: chunk.documentName,
    pageNumber: chunk.pageNumber,
    chunkIndex: chunk.chunkIndex,
    similarity: Math.round(chunk.similarity * 1000) / 1000,
    excerpt:
      chunk.content.length > 220 ? `${chunk.content.slice(0, 220).trim()}…` : chunk.content,
  }));

  const userMessageId = await insertChatMessage(env, userId, conversationId, 'user', question, []);
  const assistantMessageId = await insertChatMessage(
    env,
    userId,
    conversationId,
    'assistant',
    generated.text,
    sources,
  );

  const totalNeurons = embedNeurons + generated.estimatedNeurons;
  await recordAiUsage(env, userId, 'ai_chat', totalNeurons);

  const response: GroundedChatResponse = {
    conversationId,
    userMessageId,
    assistantMessageId,
    answer: generated.text,
    sources,
    model: generated.model,
    estimatedNeurons: totalNeurons,
    retrievalMode,
    autoEmbeddedChunks,
  };

  return jsonResponse(response, 200, request, env);
}

export async function handleRequest(request: Request, env: WorkerEnv): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: buildCorsHeaders(request, env),
    });
  }

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  try {
    if (request.method === 'GET' && path === '/api/health') {
      return jsonResponse(
        {
          ok: true,
          service: 'documind-api',
          models: WORKERS_AI_MODELS,
          dailyNeuronsLimit: getDailyNeuronsLimit(env, DAILY_NEURONS_FREE_LIMIT),
        },
        200,
        request,
        env,
      );
    }

    const user = await authenticateRequest(request, env);

    if (request.method === 'GET' && path === '/api/usage') {
      const dailyLimit = getDailyNeuronsLimit(env, DAILY_NEURONS_FREE_LIMIT);
      const usage = await getDailyAiUsage(env, user.id);
      const payload: WorkerUsageResponse = {
        neuronsUsedToday: usage.neuronsUsedToday,
        dailyNeuronsLimit: dailyLimit,
        remainingNeuronsToday: Math.max(0, dailyLimit - usage.neuronsUsedToday),
        requestsToday: usage.requestsToday,
        resetAtUtc: usage.resetAtUtc,
        breakdownToday: usage.breakdownToday,
      };
      return jsonResponse(payload, 200, request, env);
    }

    if (request.method === 'POST' && path === '/api/chat') {
      return await handleGroundedChat(request, env, user.id);
    }

    const docMatch = path.match(/^\/api\/documents\/([^/]+)\/(embed|summarize|extract)$/);
    if (request.method === 'POST' && docMatch) {
      const [, docId, action] = docMatch;
      if (action === 'embed') {
        return await handleEmbedDocument(request, env, user.id, docId);
      }
      if (action === 'summarize') {
        return await handleSummarizeDocument(request, env, user.id, docId);
      }
      if (action === 'extract') {
        return await handleExtractStructured(request, env, user.id, docId);
      }
    }

    return jsonResponse(
      { error: 'NOT_FOUND', message: `No route matches ${request.method} ${path}` },
      404,
      request,
      env,
    );
  } catch (error) {
    if (error instanceof HttpError) {
      return jsonResponse(
        {
          error: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
        error.status,
        request,
        env,
      );
    }

    const message = error instanceof Error ? error.message : 'Unexpected internal Worker error.';
    return jsonResponse(
      {
        error: 'INTERNAL_ERROR',
        message,
      },
      500,
      request,
      env,
    );
  }
}

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleRequest(request, env);
  },
};
