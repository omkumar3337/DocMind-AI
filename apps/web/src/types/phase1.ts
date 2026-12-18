export type DocumentStatus = 'ready' | 'processing' | 'queued' | 'error';

export type DocumentFileType = 'pdf' | 'markdown' | 'txt' | 'docx';

export interface DocumentItem {
  id: string;
  title: string;
  fileName: string;
  fileType: DocumentFileType;
  sizeBytes: number;
  pageCount: number;
  status: DocumentStatus;
  summary: string;
  tags: string[];
  chunkCount: number;
  uploadedAt: string;
  updatedAt: string;
}

export interface DocumentChunk {
  id: string;
  documentId: string;
  pageNumber: number;
  heading?: string;
  content: string;
  tokenCount: number;
}

export type ChatRole = 'user' | 'assistant' | 'system';

export interface ChatCitation {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  pageNumber: number;
  excerpt: string;
}

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: string;
  citations?: ChatCitation[];
  model?: string;
  tokensUsed?: number;
}

export interface UsageMetric {
  id: string;
  label: string;
  used: number;
  limit: number;
  unit: string;
  resetPeriod: 'daily' | 'monthly' | 'total';
  description?: string;
}

export interface ActivityEvent {
  id: string;
  action: string;
  target: string;
  timestamp: string;
  status: DocumentStatus;
}

export interface UserProfilePreview {
  displayName: string;
  email: string;
  planLabel: string;
  phaseNote: string;
}
