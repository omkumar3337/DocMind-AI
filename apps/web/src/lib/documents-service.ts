import type { SupabaseClient, User } from '@supabase/supabase-js';
import { chunkExtractedPages } from '@/lib/chunker';
import { createAbortError, extractPdfPages, isAbortError } from '@/lib/pdf-extractor';
import { runOcrOnPdf } from '@/lib/pdf-ocr';
import { validatePdfFile } from '@/lib/pdf-validation';
import { buildDocumentStoragePath, DOCUMENTS_BUCKET } from '@/lib/storage';
import { getSupabaseConfigError, supabase } from '@/lib/supabase';
import {
  FREE_BETA_LIMITS,
  type ConversationRecord,
  type DocumentChunkRecord,
  type DocumentRecord,
  type DocumentStatusCounts,
  type DocumentUsageSummary,
  type ExtractedPage,
  type FreeBetaLimits,
  type MessageRecord,
  type PdfMetadata,
  type UploadProgressEvent,
  type UsageActionBreakdown,
  type UsageActionType,
} from '@/types/documents';

const CHUNK_INSERT_BATCH_SIZE = 100;
const OCR_PAGE_MIN_CHARS = 15;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export interface UploadAndProcessDocumentParams {
  file: File;
  userId: string;
  enableOcr?: boolean;
  limits?: FreeBetaLimits;
  onProgress?: (event: UploadProgressEvent) => void;
  signal?: AbortSignal;
}

export interface UploadAndProcessDocumentResult {
  document: DocumentRecord;
  chunks: DocumentChunkRecord[];
  isLikelyScanned: boolean;
  usedOcr: boolean;
  ocrPageCount: number;
  metadata: PdfMetadata;
}

export interface DocumentWithChunks {
  document: DocumentRecord;
  chunks: DocumentChunkRecord[];
}

function getErrorMessage(error: unknown, fallback = 'Unexpected document service error.'): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof (error as { message: unknown }).message === 'string'
  ) {
    return (error as { message: string }).message;
  }
  return fallback;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError('Document upload and processing was cancelled.');
  }
}

function createEmptyActionBreakdown(): UsageActionBreakdown {
  return {
    document_upload: 0,
    ai_summary: 0,
    ai_chat: 0,
    ai_extract: 0,
    ai_embed: 0,
    ocr_page: 0,
    processing_failure: 0,
  };
}

function createEmptyStatusCounts(): DocumentStatusCounts {
  return {
    queued: 0,
    processing: 0,
    ready: 0,
    error: 0,
  };
}

/**
 * Ensures Supabase is configured and a valid authenticated user session is present.
 * Optionally asserts that the authenticated user matches `expectedUserId`.
 */
export async function requireAuthUser(
  expectedUserId?: string,
): Promise<{ client: SupabaseClient; user: User }> {
  if (!supabase) {
    throw new Error(
      getSupabaseConfigError() ??
        'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
    );
  }

  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    throw new Error('Your session has expired or you are not signed in. Please sign in again.');
  }

  if (expectedUserId && data.user.id !== expectedUserId) {
    throw new Error('Authenticated user does not match the requested workspace user.');
  }

  return { client: supabase, user: data.user };
}

/**
 * Fetches all documents owned by `userId`, ordered newest first.
 */
export async function listUserDocuments(userId: string): Promise<DocumentRecord[]> {
  const { client, user } = await requireAuthUser(userId);

  const { data, error } = await client
    .from('documents')
    .select(
      'id, user_id, name, mime_type, size_bytes, page_count, storage_path, extracted_text, summary, processing_status, created_at, updated_at',
    )
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(`Failed to load documents: ${error.message}`);
  }

  return (data ?? []) as DocumentRecord[];
}

/**
 * Computes live document count, total storage bytes, status breakdown, and
 * `public.usage_records` telemetry for a user against Free Beta limits.
 */
export async function getUserDocumentUsage(
  userId: string,
  limits: FreeBetaLimits = FREE_BETA_LIMITS,
): Promise<DocumentUsageSummary> {
  const { client, user } = await requireAuthUser(userId);

  const [docsResult, usageResult] = await Promise.all([
    client
      .from('documents')
      .select('id, size_bytes, page_count, processing_status')
      .eq('user_id', user.id),
    client
      .from('usage_records')
      .select('action_type, quantity, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false }),
  ]);

  if (docsResult.error) {
    throw new Error(`Failed to load document usage: ${docsResult.error.message}`);
  }

  if (usageResult.error) {
    throw new Error(`Failed to load usage telemetry: ${usageResult.error.message}`);
  }

  const docs = (docsResult.data ?? []) as Array<{
    id: string;
    size_bytes: number;
    page_count: number;
    processing_status: keyof DocumentStatusCounts;
  }>;

  const statusCounts = createEmptyStatusCounts();
  let totalSizeBytes = 0;
  let totalPages = 0;

  for (const doc of docs) {
    totalSizeBytes += Number(doc.size_bytes) || 0;
    totalPages += Number(doc.page_count) || 0;
    if (doc.processing_status in statusCounts) {
      statusCounts[doc.processing_status] += 1;
    }
  }

  const usageTelemetry = createEmptyActionBreakdown();
  const usageTelemetry24h = createEmptyActionBreakdown();
  const cutoffMs = Date.now() - ONE_DAY_MS;

  const usageRows = (usageResult.data ?? []) as Array<{
    action_type: UsageActionType;
    quantity: number;
    created_at: string;
  }>;

  for (const row of usageRows) {
    const qty = Number(row.quantity) || 0;
    if (row.action_type in usageTelemetry) {
      usageTelemetry[row.action_type] += qty;
      const timestampMs = Date.parse(row.created_at);
      if (!Number.isNaN(timestampMs) && timestampMs >= cutoffMs) {
        usageTelemetry24h[row.action_type] += qty;
      }
    }
  }

  const aiNeuronsUsed24h =
    usageTelemetry24h.ai_chat +
    usageTelemetry24h.ai_summary +
    usageTelemetry24h.ai_extract +
    usageTelemetry24h.ai_embed +
    usageTelemetry24h.ocr_page;

  return {
    documentCount: docs.length,
    totalSizeBytes,
    totalPages,
    statusCounts,
    limits,
    remainingDocuments: Math.max(0, limits.maxDocumentsPerUser - docs.length),
    remainingStorageBytes: Math.max(0, limits.maxUserStorageBytes - totalSizeBytes),
    aiNeuronsUsed24h,
    usageTelemetry,
    usageTelemetry24h,
  };
}

/**
 * Fetches a single document and its ordered page-bounded chunks (`page_number ASC, chunk_index ASC`).
 */
export async function getDocumentWithChunks(documentId: string): Promise<DocumentWithChunks> {
  const { client, user } = await requireAuthUser();

  const [docResult, chunksResult] = await Promise.all([
    client
      .from('documents')
      .select(
        'id, user_id, name, mime_type, size_bytes, page_count, storage_path, extracted_text, summary, processing_status, created_at, updated_at',
      )
      .eq('id', documentId)
      .eq('user_id', user.id)
      .maybeSingle(),
    client
      .from('document_chunks')
      .select('id, document_id, user_id, page_number, chunk_index, content, created_at')
      .eq('document_id', documentId)
      .eq('user_id', user.id)
      .order('page_number', { ascending: true })
      .order('chunk_index', { ascending: true }),
  ]);

  if (docResult.error) {
    throw new Error(`Failed to fetch document: ${docResult.error.message}`);
  }

  if (!docResult.data) {
    throw new Error('Document not found or you do not have permission to view it.');
  }

  if (chunksResult.error) {
    throw new Error(`Failed to fetch document chunks: ${chunksResult.error.message}`);
  }

  return {
    document: docResult.data as DocumentRecord,
    chunks: (chunksResult.data ?? []) as DocumentChunkRecord[],
  };
}

/**
 * Creates a short-lived signed URL for viewing or downloading a PDF in the private
 * `documents` storage bucket.
 */
export async function createSignedDocumentUrl(
  storagePath: string,
  expiresInSeconds = 300,
): Promise<string> {
  const { client } = await requireAuthUser();

  const trimmedPath = storagePath.trim();
  if (!trimmedPath) {
    throw new Error('A valid storage path is required to create a signed document URL.');
  }

  const { data, error } = await client.storage
    .from(DOCUMENTS_BUCKET)
    .createSignedUrl(trimmedPath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    throw new Error(
      `Failed to generate signed document link: ${error?.message ?? 'Missing signed URL.'}`,
    );
  }

  return data.signedUrl;
}

function mergeOcrPages(
  basePages: ExtractedPage[],
  ocrPages: ExtractedPage[],
): ExtractedPage[] {
  const ocrByPage = new Map<number, ExtractedPage>(
    ocrPages.map((page) => [page.pageNumber, page]),
  );

  return basePages.map((page) => {
    const ocrResult = ocrByPage.get(page.pageNumber);
    if (!ocrResult) {
      return page;
    }

    if (ocrResult.text.length > page.text.length) {
      return {
        pageNumber: page.pageNumber,
        text: ocrResult.text,
        charCount: ocrResult.charCount,
        usedOcr: true,
      };
    }

    return page;
  });
}

/**
 * Validates a PDF against size/header/quota limits, extracts page-bounded text via
 * PDF.js (and lazy-loaded Tesseract OCR when enabled & needed), uploads the PDF
 * binary to private Supabase Storage, and persists `documents` + `document_chunks`.
 */
export async function uploadAndProcessDocument(
  params: UploadAndProcessDocumentParams,
): Promise<UploadAndProcessDocumentResult> {
  const {
    file,
    userId,
    enableOcr = false,
    limits = FREE_BETA_LIMITS,
    onProgress,
    signal,
  } = params;

  throwIfAborted(signal);
  onProgress?.({
    stage: 'validating',
    progress: 5,
    message: 'Validating PDF file signature and size...',
  });

  const validation = await validatePdfFile(file, limits.maxFileSizeBytes);
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Selected file is not a valid PDF.');
  }

  throwIfAborted(signal);
  onProgress?.({
    stage: 'checking-quota',
    progress: 12,
    message: 'Checking Free Beta document and storage quotas...',
  });

  const { client, user } = await requireAuthUser(userId);
  const usage = await getUserDocumentUsage(user.id, limits);

  if (usage.documentCount >= limits.maxDocumentsPerUser) {
    throw new Error(
      `Free Beta limit reached (${limits.maxDocumentsPerUser} documents). Delete an existing document before uploading a new one.`,
    );
  }

  if (usage.totalSizeBytes + file.size > limits.maxUserStorageBytes) {
    const limitMb = Math.round(limits.maxUserStorageBytes / (1024 * 1024));
    throw new Error(
      `Free Beta storage quota exceeded (${limitMb} MB total limit). Delete an existing document or choose a smaller PDF.`,
    );
  }

  throwIfAborted(signal);
  const documentId = crypto.randomUUID();
  const storagePath = buildDocumentStoragePath(user.id, documentId, file.name);

  onProgress?.({
    stage: 'extracting',
    progress: 20,
    message: 'Extracting text per page with PDF.js...',
  });

  const extraction = await extractPdfPages(file, {
    maxPages: limits.maxPdfPages,
    signal,
    onProgress: (currentPage, totalPages) => {
      const ratio = totalPages > 0 ? currentPage / totalPages : 1;
      onProgress?.({
        stage: 'extracting',
        progress: Math.round(20 + ratio * 30),
        message: `Extracting text from page ${currentPage} of ${totalPages}...`,
        currentPage,
        totalPages,
      });
    },
  });

  let pages = extraction.pages;
  let usedOcr = false;
  let ocrPageCount = 0;

  if (extraction.isLikelyScanned) {
    if (!enableOcr) {
      throw new Error(
        'This PDF appears to be scanned or image-only with very little selectable text. Enable "Optional OCR" and try uploading again.',
      );
    }

    const pagesNeedingOcr =
      extraction.totalChars < 40
        ? pages.map((page) => page.pageNumber)
        : pages
            .filter((page) => page.charCount < OCR_PAGE_MIN_CHARS)
            .map((page) => page.pageNumber);

    if (pagesNeedingOcr.length > 0) {
      onProgress?.({
        stage: 'ocr',
        progress: 52,
        message: `Running client-side OCR on ${pagesNeedingOcr.length} scanned page(s)...`,
        currentPage: 0,
        totalPages: pagesNeedingOcr.length,
      });

      const ocrPages = await runOcrOnPdf(file, {
        pageNumbers: pagesNeedingOcr,
        signal,
        onProgress: (completed, total, currentPage) => {
          const ratio = total > 0 ? completed / total : 1;
          onProgress?.({
            stage: 'ocr',
            progress: Math.round(52 + ratio * 23),
            message: `OCR completed page ${currentPage} (${completed}/${total})...`,
            currentPage: completed,
            totalPages: total,
          });
        },
      });

      pages = mergeOcrPages(pages, ocrPages);
      usedOcr = ocrPages.length > 0;
      ocrPageCount = ocrPages.length;
    }
  }

  throwIfAborted(signal);
  onProgress?.({
    stage: 'chunking',
    progress: 78,
    message: 'Creating page-bounded chunks...',
  });

  const chunkDrafts = chunkExtractedPages(pages);
  if (chunkDrafts.length === 0) {
    throw new Error(
      'No readable text could be extracted from this PDF. If it is a scan, verify that Optional OCR is enabled.',
    );
  }

  const fullText = pages
    .map((page) => page.text)
    .filter((text) => text.length > 0)
    .join('\n\n');

  let storageUploaded = false;
  let documentInserted = false;

  try {
    throwIfAborted(signal);
    onProgress?.({
      stage: 'uploading',
      progress: 84,
      message: 'Uploading encrypted PDF to private storage...',
    });

    const { error: uploadError } = await client.storage
      .from(DOCUMENTS_BUCKET)
      .upload(storagePath, file, {
        upsert: false,
        contentType: 'application/pdf',
      });

    if (uploadError) {
      throw new Error(`Storage upload failed: ${uploadError.message}`);
    }
    storageUploaded = true;

    throwIfAborted(signal);
    onProgress?.({
      stage: 'saving',
      progress: 90,
      message: 'Saving document record and indexing chunks...',
    });

    const { data: insertedDoc, error: insertDocError } = await client
      .from('documents')
      .insert({
        id: documentId,
        user_id: user.id,
        name: file.name.trim() || 'document.pdf',
        mime_type: 'application/pdf',
        size_bytes: file.size,
        page_count: extraction.pageCount,
        storage_path: storagePath,
        extracted_text: fullText || null,
        processing_status: 'processing',
      })
      .select(
        'id, user_id, name, mime_type, size_bytes, page_count, storage_path, extracted_text, summary, processing_status, created_at, updated_at',
      )
      .single();

    if (insertDocError || !insertedDoc) {
      throw new Error(
        `Failed to save document metadata: ${insertDocError?.message ?? 'Missing document row.'}`,
      );
    }
    documentInserted = true;

    const insertedChunks: DocumentChunkRecord[] = [];
    for (let offset = 0; offset < chunkDrafts.length; offset += CHUNK_INSERT_BATCH_SIZE) {
      throwIfAborted(signal);
      const batch = chunkDrafts.slice(offset, offset + CHUNK_INSERT_BATCH_SIZE).map((chunk) => ({
        document_id: documentId,
        user_id: user.id,
        page_number: chunk.page_number,
        chunk_index: chunk.chunk_index,
        content: chunk.content,
      }));

      const { data: savedBatch, error: batchError } = await client
        .from('document_chunks')
        .insert(batch)
        .select('id, document_id, user_id, page_number, chunk_index, content, created_at');

      if (batchError) {
        throw new Error(`Failed to store document chunks: ${batchError.message}`);
      }

      if (savedBatch) {
        insertedChunks.push(...(savedBatch as DocumentChunkRecord[]));
      }
    }

    throwIfAborted(signal);
    const { data: readyDoc, error: readyError } = await client
      .from('documents')
      .update({ processing_status: 'ready' })
      .eq('id', documentId)
      .eq('user_id', user.id)
      .select(
        'id, user_id, name, mime_type, size_bytes, page_count, storage_path, extracted_text, summary, processing_status, created_at, updated_at',
      )
      .single();

    if (readyError || !readyDoc) {
      throw new Error(
        `Failed to finalize document status: ${readyError?.message ?? 'Update returned no row.'}`,
      );
    }

    onProgress?.({
      stage: 'ready',
      progress: 100,
      message: 'Document processed and ready.',
    });

    return {
      document: readyDoc as DocumentRecord,
      chunks: insertedChunks,
      isLikelyScanned: extraction.isLikelyScanned,
      usedOcr,
      ocrPageCount,
      metadata: extraction.metadata,
    };
  } catch (error) {
    if (isAbortError(error)) {
      if (documentInserted) {
        await client
          .from('documents')
          .delete()
          .eq('id', documentId)
          .eq('user_id', user.id)
          .then(() => undefined, () => undefined);
      }
      if (storageUploaded) {
        await client.storage
          .from(DOCUMENTS_BUCKET)
          .remove([storagePath])
          .then(() => undefined, () => undefined);
      }
      onProgress?.({
        stage: 'error',
        progress: 0,
        message: 'Upload cancelled and cleaned up.',
      });
      throw error;
    }

    if (documentInserted) {
      await client
        .from('documents')
        .update({ processing_status: 'error' })
        .eq('id', documentId)
        .eq('user_id', user.id)
        .then(() => undefined, () => undefined);
    } else if (storageUploaded) {
      await client.storage
        .from(DOCUMENTS_BUCKET)
        .remove([storagePath])
        .then(() => undefined, () => undefined);
    }

    const message = getErrorMessage(error, 'Failed to process and upload PDF.');
    onProgress?.({
      stage: 'error',
      progress: 0,
      message,
    });
    throw error instanceof Error ? error : new Error(message);
  }
}

/**
 * Deletes the private Storage object first, then deletes the database document row
 * (cascading `document_chunks`, `conversations`, and `messages`).
 */
export async function deleteUserDocument(
  documentId: string,
  storagePath: string,
): Promise<void> {
  const { client, user } = await requireAuthUser();

  const trimmedPath = storagePath.trim();
  if (trimmedPath) {
    const { error: storageError } = await client.storage
      .from(DOCUMENTS_BUCKET)
      .remove([trimmedPath]);

    if (storageError) {
      throw new Error(`Failed to remove stored PDF file: ${storageError.message}`);
    }
  }

  const { error: dbError } = await client
    .from('documents')
    .delete()
    .eq('id', documentId)
    .eq('user_id', user.id);

  if (dbError) {
    throw new Error(`Failed to delete document record: ${dbError.message}`);
  }
}

/**
 * Fetches persisted AI conversations owned by `userId`, ordered most recently updated first.
 */
export async function listUserConversations(userId: string): Promise<ConversationRecord[]> {
  const { client, user } = await requireAuthUser(userId);

  const { data, error } = await client
    .from('conversations')
    .select('id, user_id, document_id, title, created_at, updated_at')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false });

  if (error) {
    throw new Error(`Failed to load conversations: ${error.message}`);
  }

  return (data ?? []) as ConversationRecord[];
}

/**
 * Fetches ordered messages (with grounded citation `sources`) for a conversation.
 */
export async function getConversationMessages(conversationId: string): Promise<MessageRecord[]> {
  const { client, user } = await requireAuthUser();

  const { data, error } = await client
    .from('messages')
    .select('id, conversation_id, user_id, role, content, sources, created_at')
    .eq('conversation_id', conversationId)
    .eq('user_id', user.id)
    .order('created_at', { ascending: true });

  if (error) {
    throw new Error(`Failed to load conversation messages: ${error.message}`);
  }

  return ((data ?? []) as MessageRecord[]).map((msg) => ({
    ...msg,
    sources: Array.isArray(msg.sources) ? msg.sources : [],
  }));
}

/**
 * Deletes a conversation and its cascaded messages.
 */
export async function deleteUserConversation(conversationId: string): Promise<void> {
  const { client, user } = await requireAuthUser();

  const { error } = await client
    .from('conversations')
    .delete()
    .eq('id', conversationId)
    .eq('user_id', user.id);

  if (error) {
    throw new Error(`Failed to delete conversation: ${error.message}`);
  }
}
