import type { StructuredExtractionData } from '@documind/shared';

export interface PromptChunk {
  id: string;
  documentId: string;
  documentName: string;
  pageNumber: number;
  chunkIndex: number;
  content: string;
  similarity: number;
}

const MAX_CONTEXT_CHARS = 7_500;
const MAX_SUMMARY_INPUT_CHARS = 10_000;

export function buildSummaryMessages(
  documentName: string,
  chunks: Array<{ pageNumber: number; content: string }>,
): Array<{ role: 'system' | 'user'; content: string }> {
  let context = '';
  for (const chunk of chunks) {
    const snippet = `[Page ${chunk.pageNumber}]\n${chunk.content.trim()}\n\n`;
    if (context.length + snippet.length > MAX_SUMMARY_INPUT_CHARS) {
      break;
    }
    context += snippet;
  }

  return [
    {
      role: 'system',
      content:
        'You are DocuMind AI. Summarize the provided PDF excerpts accurately and concisely. ' +
        'Use bullet points for key findings, obligations, dates, and numbers. ' +
        'Cite page numbers like (p. 2) when referencing facts. Never invent details not in the text.',
    },
    {
      role: 'user',
      content: `Summarize "${documentName}" using only these extracted page excerpts:\n\n${context}`,
    },
  ];
}

export function buildStructuredExtractionMessages(
  documentName: string,
  chunks: Array<{ pageNumber: number; content: string }>,
): Array<{ role: 'system' | 'user'; content: string }> {
  let context = '';
  for (const chunk of chunks) {
    const snippet = `[Page ${chunk.pageNumber}]\n${chunk.content.trim()}\n\n`;
    if (context.length + snippet.length > MAX_SUMMARY_INPUT_CHARS) {
      break;
    }
    context += snippet;
  }

  return [
    {
      role: 'system',
      content:
        'You extract structured metadata from document excerpts. Return valid JSON matching the requested schema. ' +
        'Only include facts explicitly present in the excerpts; return empty arrays if none are found.',
    },
    {
      role: 'user',
      content: `Extract structured fields from "${documentName}":\n\n${context}`,
    },
  ];
}

export const STRUCTURED_EXTRACTION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    documentType: { type: 'string' },
    dates: { type: 'array', items: { type: 'string' } },
    monetaryAmounts: { type: 'array', items: { type: 'string' } },
    keyEntities: { type: 'array', items: { type: 'string' } },
    actionItems: { type: 'array', items: { type: 'string' } },
  },
  required: ['documentType', 'dates', 'monetaryAmounts', 'keyEntities', 'actionItems'],
} as const;

export function normalizeStructuredExtraction(raw: unknown): StructuredExtractionData {
  const empty: StructuredExtractionData = {
    documentType: 'PDF Document',
    dates: [],
    monetaryAmounts: [],
    keyEntities: [],
    actionItems: [],
  };

  if (!raw || typeof raw !== 'object') {
    return empty;
  }

  const record = raw as Record<string, unknown>;
  const toStringArray = (val: unknown): string[] =>
    Array.isArray(val)
      ? val.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : [];

  return {
    documentType:
      typeof record.documentType === 'string' && record.documentType.trim()
        ? record.documentType.trim()
        : empty.documentType,
    dates: toStringArray(record.dates),
    monetaryAmounts: toStringArray(record.monetaryAmounts),
    keyEntities: toStringArray(record.keyEntities),
    actionItems: toStringArray(record.actionItems),
  };
}

export function buildGroundedChatMessages(
  question: string,
  chunks: PromptChunk[],
  history: Array<{ role: 'user' | 'assistant' | 'system'; content: string }> = [],
): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
  let context = '';
  for (const chunk of chunks) {
    const block = `[Source: ${chunk.documentName}, p.${chunk.pageNumber}, chunk #${chunk.chunkIndex}]\n${chunk.content.trim()}\n\n`;
    if (context.length + block.length > MAX_CONTEXT_CHARS) {
      break;
    }
    context += block;
  }

  const trimmedHistory = history
    .filter((msg) => msg.role === 'user' || msg.role === 'assistant')
    .slice(-4)
    .map((msg) => ({
      role: msg.role as 'user' | 'assistant',
      content: msg.content.slice(0, 800),
    }));

  return [
    {
      role: 'system',
      content:
        'You are DocuMind AI, a grounded document assistant. Answer the question using ONLY the provided document sources. ' +
        'Always cite supporting claims inline using [DocumentName, p.X]. ' +
        'If the sources do not contain the answer, clearly state that the selected documents do not contain enough information.',
    },
    ...trimmedHistory,
    {
      role: 'user',
      content: `Sources:\n${context}\nQuestion: ${question.trim()}`,
    },
  ];
}

/**
 * Lightweight keyword fallback when a document has no matching vector chunks yet.
 */
export function lexicalScoreChunks(
  question: string,
  chunks: Array<{
    id: string;
    documentId: string;
    documentName: string;
    pageNumber: number;
    chunkIndex: number;
    content: string;
  }>,
  limit = 6,
): PromptChunk[] {
  const tokens = Array.from(
    new Set(
      question
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 2),
    ),
  );

  const scored = chunks.map((chunk) => {
    const lower = chunk.content.toLowerCase();
    let hits = 0;
    for (const token of tokens) {
      if (lower.includes(token)) {
        hits += 1;
      }
    }
    const similarity = tokens.length > 0 ? hits / tokens.length : 0.1;
    return {
      ...chunk,
      similarity,
      hits,
    };
  });

  scored.sort((a, b) => b.hits - a.hits || a.pageNumber - b.pageNumber || a.chunkIndex - b.chunkIndex);
  return scored.slice(0, limit).map(({ hits: _hits, ...rest }) => rest);
}
