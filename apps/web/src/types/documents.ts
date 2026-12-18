export type DocumentProcessingStatus = 'queued' | 'processing' | 'ready' | 'error';

export type UploadProgressStage =
  | 'validating'
  | 'checking-quota'
  | 'extracting'
  | 'ocr'
  | 'chunking'
  | 'uploading'
  | 'saving'
  | 'ready'
  | 'error';

export interface UploadProgressEvent {
  stage: UploadProgressStage;
  progress: number;
  message: string;
  currentPage?: number;
  totalPages?: number;
}

export interface FreeBetaLimits {
  maxFileSizeBytes: number;
  maxDocumentsPerUser: number;
  maxUserStorageBytes: number;
  maxPdfPages: number;
}

export const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MiB
export const MAX_DOCUMENTS_PER_USER = 20;
export const MAX_USER_STORAGE_BYTES = 100 * 1024 * 1024; // 100 MiB
export const MAX_PDF_PAGES = 150;

export const FREE_BETA_LIMITS: FreeBetaLimits = {
  maxFileSizeBytes: MAX_FILE_SIZE_BYTES,
  maxDocumentsPerUser: MAX_DOCUMENTS_PER_USER,
  maxUserStorageBytes: MAX_USER_STORAGE_BYTES,
  maxPdfPages: MAX_PDF_PAGES,
};

export interface DocumentRecord {
  id: string;
  user_id: string;
  name: string;
  mime_type: 'application/pdf';
  size_bytes: number;
  page_count: number;
  storage_path: string;
  extracted_text: string | null;
  summary: string | null;
  processing_status: DocumentProcessingStatus;
  created_at: string;
  updated_at: string;
}

export interface DocumentChunkRecord {
  id: string;
  document_id: string;
  user_id: string;
  page_number: number;
  chunk_index: number;
  content: string;
  created_at: string;
}

export interface ExtractedPage {
  pageNumber: number;
  text: string;
  charCount: number;
  usedOcr?: boolean;
}

export interface PdfMetadata {
  title: string | null;
  author: string | null;
}

export interface PdfExtractionResult {
  pageCount: number;
  pages: ExtractedPage[];
  fullText: string;
  totalChars: number;
  isLikelyScanned: boolean;
  metadata: PdfMetadata;
}

export interface DocumentStatusCounts {
  queued: number;
  processing: number;
  ready: number;
  error: number;
}

export type UsageActionType =
  | 'document_upload'
  | 'ai_summary'
  | 'ai_chat'
  | 'ai_extract'
  | 'ai_embed'
  | 'ocr_page'
  | 'processing_failure';

export interface UsageActionBreakdown {
  document_upload: number;
  ai_summary: number;
  ai_chat: number;
  ai_extract: number;
  ai_embed: number;
  ocr_page: number;
  processing_failure: number;
}

export interface DocumentUsageSummary {
  documentCount: number;
  totalSizeBytes: number;
  totalPages: number;
  statusCounts: DocumentStatusCounts;
  limits: FreeBetaLimits;
  remainingDocuments: number;
  remainingStorageBytes: number;
  aiNeuronsUsed24h: number;
  usageTelemetry: UsageActionBreakdown;
  usageTelemetry24h: UsageActionBreakdown;
}

export interface CitationSource {
  chunkId: string;
  documentId: string;
  documentName: string;
  pageNumber: number;
  chunkIndex: number;
  similarity: number;
  excerpt: string;
}

export interface ConversationRecord {
  id: string;
  user_id: string;
  document_id: string | null;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface MessageRecord {
  id: string;
  conversation_id: string;
  user_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  sources: CitationSource[];
  created_at: string;
}

export interface StructuredExtractionData {
  documentType: string;
  dates: string[];
  monetaryAmounts: string[];
  keyEntities: string[];
  actionItems: string[];
}
