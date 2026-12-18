import type { PDFDocumentProxy } from 'pdfjs-dist';
import { createAbortError, destroyPdfDocument, openPdfDocument } from '@/lib/pdf-extractor';
import type { ExtractedPage } from '@/types/documents';

const DEFAULT_OCR_SCALE = 1.5;
const DEFAULT_MAX_CANVAS_DIMENSION_PX = 2048;

export interface PdfOcrOptions {
  pageNumbers?: number[];
  scale?: number;
  maxDimensionPx?: number;
  language?: string;
  onProgress?: (completed: number, total: number, currentPage: number) => void;
  signal?: AbortSignal;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError('OCR processing was cancelled.');
  }
}

function computeBoundedScale(
  baseWidth: number,
  baseHeight: number,
  requestedScale: number,
  maxDimensionPx: number,
): number {
  const maxBaseDim = Math.max(baseWidth, baseHeight, 1);
  const cappedScale = maxDimensionPx / maxBaseDim;
  return Math.max(0.5, Math.min(requestedScale, cappedScale));
}

/**
 * Lazy-loaded client-side OCR helper. Dynamically imports `tesseract.js` ONLY
 * when invoked so the initial app bundle remains lightweight, renders target
 * PDF pages onto a single reused canvas capped for 8 GB RAM machines, and
 * terminates the Tesseract worker in `finally`.
 */
export async function runOcrOnPdf(
  file: File,
  options: PdfOcrOptions = {},
): Promise<ExtractedPage[]> {
  const {
    pageNumbers,
    scale = DEFAULT_OCR_SCALE,
    maxDimensionPx = DEFAULT_MAX_CANVAS_DIMENSION_PX,
    language = 'eng',
    onProgress,
    signal,
  } = options;

  if (typeof document === 'undefined') {
    throw new Error('Client-side OCR requires a browser DOM canvas environment.');
  }

  throwIfAborted(signal);

  let pdfDoc: PDFDocumentProxy | null = null;
  let tesseractWorker: Awaited<ReturnType<(typeof import('tesseract.js'))['createWorker']>> | null =
    null;
  const canvas = document.createElement('canvas');

  try {
    pdfDoc = await openPdfDocument(file, signal);
    const totalPdfPages = pdfDoc.numPages;

    const targetPages =
      pageNumbers && pageNumbers.length > 0
        ? Array.from(
            new Set(
              pageNumbers.filter(
                (pageNum) => Number.isInteger(pageNum) && pageNum >= 1 && pageNum <= totalPdfPages,
              ),
            ),
          ).sort((a, b) => a - b)
        : Array.from({ length: totalPdfPages }, (_, idx) => idx + 1);

    if (targetPages.length === 0) {
      return [];
    }

    throwIfAborted(signal);
    const { createWorker } = await import('tesseract.js');
    throwIfAborted(signal);

    tesseractWorker = await createWorker(language);
    throwIfAborted(signal);

    const results: ExtractedPage[] = [];

    for (let index = 0; index < targetPages.length; index++) {
      const pageNumber = targetPages[index];
      throwIfAborted(signal);

      const page = await pdfDoc.getPage(pageNumber);
      try {
        const unscaledViewport = page.getViewport({ scale: 1 });
        const safeScale = computeBoundedScale(
          unscaledViewport.width,
          unscaledViewport.height,
          scale,
          maxDimensionPx,
        );
        const viewport = page.getViewport({ scale: safeScale });

        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));

        const renderTask = page.render({
          canvas,
          viewport,
        });

        const abortRender = () => {
          renderTask.cancel();
        };
        signal?.addEventListener('abort', abortRender, { once: true });

        try {
          await renderTask.promise;
        } finally {
          signal?.removeEventListener('abort', abortRender);
        }

        throwIfAborted(signal);
        const recognition = await tesseractWorker.recognize(canvas);
        throwIfAborted(signal);

        const text = (recognition.data?.text ?? '').trim();
        results.push({
          pageNumber,
          text,
          charCount: text.length,
          usedOcr: true,
        });
      } finally {
        page.cleanup();
      }

      onProgress?.(index + 1, targetPages.length, pageNumber);
    }

    return results;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    if (tesseractWorker) {
      await tesseractWorker.terminate().catch(() => undefined);
    }
    if (pdfDoc) {
      await destroyPdfDocument(pdfDoc);
    }
  }
}
