import type { ExtractedPage } from '@/types/documents';

export interface ChunkerOptions {
  maxChars?: number;
  overlapChars?: number;
}

export interface DocumentChunkDraft {
  page_number: number;
  chunk_index: number;
  content: string;
}

const DEFAULT_MAX_CHARS = 1200;
const DEFAULT_OVERLAP_CHARS = 150;

function normalizePageText(rawText: string): string {
  return rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function findSplitEnd(text: string, start: number, maxEnd: number): number {
  if (maxEnd >= text.length) {
    return text.length;
  }

  const windowLength = maxEnd - start;
  const minBoundaryOffset = Math.floor(windowLength * 0.55);
  const searchFloor = start + minBoundaryOffset;

  const paragraphBreak = text.lastIndexOf('\n\n', maxEnd);
  if (paragraphBreak >= searchFloor) {
    return paragraphBreak + 2;
  }

  const lineBreak = text.lastIndexOf('\n', maxEnd);
  if (lineBreak >= searchFloor) {
    return lineBreak + 1;
  }

  const sentenceBreak = text.lastIndexOf('. ', maxEnd);
  if (sentenceBreak >= searchFloor) {
    return sentenceBreak + 2;
  }

  const wordBreak = text.lastIndexOf(' ', maxEnd);
  if (wordBreak >= searchFloor) {
    return wordBreak + 1;
  }

  return maxEnd;
}

/**
 * Splits extracted PDF pages into database-ready chunks while preserving strict
 * page boundaries. Adjacent pages are never merged into a single chunk, empty
 * pages are skipped, and `chunk_index` increments sequentially from 0 across
 * the document.
 */
export function chunkExtractedPages(
  pages: ExtractedPage[],
  options: ChunkerOptions = {},
): DocumentChunkDraft[] {
  const maxChars = Math.max(1, Math.floor(options.maxChars ?? DEFAULT_MAX_CHARS));
  const requestedOverlap = Math.max(0, Math.floor(options.overlapChars ?? DEFAULT_OVERLAP_CHARS));
  const overlapChars = maxChars > 1 ? Math.min(requestedOverlap, maxChars - 1) : 0;

  const sortedPages = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const chunks: DocumentChunkDraft[] = [];
  let chunkIndex = 0;

  for (const page of sortedPages) {
    if (page.pageNumber < 1) {
      continue;
    }

    const normalized = normalizePageText(page.text);
    if (!normalized) {
      continue;
    }

    if (normalized.length <= maxChars) {
      chunks.push({
        page_number: page.pageNumber,
        chunk_index: chunkIndex++,
        content: normalized,
      });
      continue;
    }

    let start = 0;
    while (start < normalized.length) {
      const targetEnd = Math.min(start + maxChars, normalized.length);
      const end = findSplitEnd(normalized, start, targetEnd);
      const slice = normalized.slice(start, end).trim();

      if (slice.length > 0) {
        chunks.push({
          page_number: page.pageNumber,
          chunk_index: chunkIndex++,
          content: slice,
        });
      }

      if (end >= normalized.length) {
        break;
      }

      const nextStart = Math.max(start + 1, end - overlapChars);
      start = nextStart;
    }
  }

  return chunks;
}
