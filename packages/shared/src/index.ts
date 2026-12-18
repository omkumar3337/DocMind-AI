export const WORKERS_AI_MODELS = {
  chatPrimary: '@cf/meta/llama-3.1-8b-instruct-fast',
  chatFallback: '@cf/meta/llama-3.2-1b-instruct',
  structuredJson: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  embeddings: '@cf/baai/bge-small-en-v1.5',
} as const;

export type WorkersAiModelId = (typeof WORKERS_AI_MODELS)[keyof typeof WORKERS_AI_MODELS];

export const EMBEDDING_DIMENSIONS = 384;
export const DAILY_NEURONS_FREE_LIMIT = 10_000;
export const NEURONS_SOFT_FALLBACK_THRESHOLD = 8_500;

/**
 * Approximate Workers AI Neuron rates per 1M tokens (from docs/free-tier-verification.md).
 */
export const MODEL_NEURON_RATES: Record<
  WorkersAiModelId,
  { inputPerMillion: number; outputPerMillion: number }
> = {
  '@cf/meta/llama-3.1-8b-instruct-fast': {
    inputPerMillion: 4_119,
    outputPerMillion: 34_868,
  },
  '@cf/meta/llama-3.2-1b-instruct': {
    inputPerMillion: 2_457,
    outputPerMillion: 18_252,
  },
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast': {
    inputPerMillion: 26_668,
    outputPerMillion: 204_805,
  },
  '@cf/baai/bge-small-en-v1.5': {
    inputPerMillion: 1_841,
    outputPerMillion: 0,
  },
};

export function estimateTokenCount(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

export function estimateNeurons(
  model: WorkersAiModelId,
  inputTokens: number,
  outputTokens = 0,
): number {
  const rates = MODEL_NEURON_RATES[model];
  const raw =
    (Math.max(0, inputTokens) / 1_000_000) * rates.inputPerMillion +
    (Math.max(0, outputTokens) / 1_000_000) * rates.outputPerMillion;
  return Math.max(1, Math.ceil(raw));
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

export interface EmbedDocumentResponse {
  documentId: string;
  embeddedCount: number;
  skippedAlreadyEmbedded: number;
  totalChunks: number;
  model: string;
  estimatedNeurons: number;
}

export interface SummarizeDocumentResponse {
  documentId: string;
  summary: string;
  cached: boolean;
  model: string;
  estimatedNeurons: number;
}

export interface StructuredExtractionData {
  documentType: string;
  dates: string[];
  monetaryAmounts: string[];
  keyEntities: string[];
  actionItems: string[];
}

export interface ExtractStructuredResponse {
  documentId: string;
  extraction: StructuredExtractionData;
  model: string;
  estimatedNeurons: number;
}

export interface GroundedChatRequest {
  question: string;
  documentIds?: string[];
  conversationId?: string;
}

export interface GroundedChatResponse {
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

export interface WorkerUsageResponse {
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
