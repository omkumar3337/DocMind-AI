import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
} from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  MAX_PDF_PAGES,
  type ExtractedPage,
  type PdfExtractionResult,
  type PdfMetadata,
} from '@/types/documents';

const TOTAL_SCANNED_CHAR_THRESHOLD = 40;
const AVG_CHARS_PER_PAGE_SCANNED_THRESHOLD = 15;

let workerConfigured = false;

export function ensurePdfWorkerConfigured(): void {
  if (!workerConfigured) {
    GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    workerConfigured = true;
  }
}

export function createAbortError(message = 'PDF processing was cancelled.'): DOMException {
  return new DOMException(message, 'AbortError');
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

/**
 * Releases PDF.js page/font caches and terminates the document loading task/worker.
 */
export async function destroyPdfDocument(pdfDoc: PDFDocumentProxy | null): Promise<void> {
  if (!pdfDoc) {
    return;
  }

  try {
    if (typeof pdfDoc.cleanup === 'function') {
      await pdfDoc.cleanup();
    }
  } catch {
    // Ignore cleanup failures during teardown
  }

  try {
    const legacyDoc = pdfDoc as unknown as { destroy?: () => Promise<void> | void };
    if (typeof legacyDoc.destroy === 'function') {
      await legacyDoc.destroy();
    } else if (pdfDoc.loadingTask && typeof pdfDoc.loadingTask.destroy === 'function') {
      await pdfDoc.loadingTask.destroy();
    }
  } catch {
    // Ignore destroy failures during teardown
  }
}

/**
 * Opens a browser File in PDF.js using the Vite-bundled Web Worker and wires
 * AbortSignal cancellation to the loading task. Callers must call
 * `destroyPdfDocument(pdfDoc)` in a `finally` block.
 */
export async function openPdfDocument(
  file: File,
  signal?: AbortSignal,
): Promise<PDFDocumentProxy> {
  throwIfAborted(signal);
  ensurePdfWorkerConfigured();

  const arrayBuffer = await file.arrayBuffer();
  throwIfAborted(signal);

  const loadingTask: PDFDocumentLoadingTask = getDocument({
    data: new Uint8Array(arrayBuffer),
  });

  const onAbort = () => {
    void loadingTask.destroy();
  };

  if (signal) {
    signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    const pdfDoc = await loadingTask.promise;
    throwIfAborted(signal);
    return pdfDoc;
  } catch (error) {
    if (signal?.aborted) {
      throw createAbortError();
    }
    throw error;
  } finally {
    if (signal) {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

function extractPageTextFromContent(
  items: Array<{ str?: string; hasEOL?: boolean }>,
): string {
  const lines: string[] = [];
  let currentLine = '';

  for (const item of items) {
    const chunk = typeof item.str === 'string' ? item.str : '';
    if (chunk) {
      if (currentLine && !currentLine.endsWith(' ') && !chunk.startsWith(' ')) {
        currentLine += ' ';
      }
      currentLine += chunk;
    }

    if (item.hasEOL) {
      const trimmedLine = currentLine.trim();
      if (trimmedLine) {
        lines.push(trimmedLine);
      }
      currentLine = '';
    }
  }

  const trailing = currentLine.trim();
  if (trailing) {
    lines.push(trailing);
  }

  return lines.join('\n').trim();
}

function parsePdfMetadata(rawInfo: unknown): PdfMetadata {
  if (!rawInfo || typeof rawInfo !== 'object') {
    return { title: null, author: null };
  }

  const infoRecord = rawInfo as Record<string, unknown>;
  const rawTitle = typeof infoRecord.Title === 'string' ? infoRecord.Title.trim() : '';
  const rawAuthor = typeof infoRecord.Author === 'string' ? infoRecord.Author.trim() : '';

  return {
    title: rawTitle || null,
    author: rawAuthor || null,
  };
}

export interface ExtractPdfPagesOptions {
  onProgress?: (page: number, total: number) => void;
  signal?: AbortSignal;
  maxPages?: number;
}

/**
 * Extracts per-page text and document metadata from a PDF file using a PDF.js
 * Web Worker. Preserves strict page boundaries, detects likely scanned PDFs,
 * and destroys the PDF.js document handle in `finally` to bound memory usage.
 */
export async function extractPdfPages(
  file: File,
  options: ExtractPdfPagesOptions = {},
): Promise<PdfExtractionResult> {
  const { onProgress, signal, maxPages = MAX_PDF_PAGES } = options;
  let pdfDoc: PDFDocumentProxy | null = null;

  try {
    pdfDoc = await openPdfDocument(file, signal);
    const totalPages = pdfDoc.numPages;

    if (totalPages < 1) {
      throw new Error('The selected PDF contains no readable pages.');
    }

    if (totalPages > maxPages) {
      throw new Error(
        `This PDF has ${totalPages} pages, which exceeds the Free Beta limit of ${maxPages} pages.`,
      );
    }

    let metadata: PdfMetadata = { title: null, author: null };
    try {
      const meta = await pdfDoc.getMetadata();
      metadata = parsePdfMetadata(meta?.info);
    } catch {
      metadata = { title: null, author: null };
    }

    const pages: ExtractedPage[] = [];

    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber++) {
      throwIfAborted(signal);

      const page = await pdfDoc.getPage(pageNumber);
      try {
        const textContent = await page.getTextContent();
        throwIfAborted(signal);

        const text = extractPageTextFromContent(
          textContent.items as Array<{ str?: string; hasEOL?: boolean }>,
        );

        pages.push({
          pageNumber,
          text,
          charCount: text.length,
          usedOcr: false,
        });
      } finally {
        page.cleanup();
      }

      onProgress?.(pageNumber, totalPages);
    }

    const totalChars = pages.reduce((sum, page) => sum + page.charCount, 0);
    const avgCharsPerPage = totalPages > 0 ? totalChars / totalPages : 0;
    const isLikelyScanned =
      totalChars < TOTAL_SCANNED_CHAR_THRESHOLD ||
      avgCharsPerPage < AVG_CHARS_PER_PAGE_SCANNED_THRESHOLD;

    const fullText = pages
      .map((page) => page.text)
      .filter((text) => text.length > 0)
      .join('\n\n');

    return {
      pageCount: totalPages,
      pages,
      fullText,
      totalChars,
      isLikelyScanned,
      metadata,
    };
  } finally {
    await destroyPdfDocument(pdfDoc);
  }
}
