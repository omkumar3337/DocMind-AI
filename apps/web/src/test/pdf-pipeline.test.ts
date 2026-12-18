import { beforeEach, describe, expect, it, vi } from 'vitest';
import { chunkExtractedPages } from '@/lib/chunker';
import { validatePdfFile } from '@/lib/pdf-validation';
import { MAX_FILE_SIZE_BYTES, type ExtractedPage } from '@/types/documents';

const mockPipelineState = vi.hoisted(() => ({
  getUser: vi.fn(),
  from: vi.fn(),
  storageUpload: vi.fn(),
  storageRemove: vi.fn(),
  storageCreateSignedUrl: vi.fn(),
  extractPdfPages: vi.fn(),
  runOcrOnPdf: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  getSupabaseConfigError: () => null,
  supabase: {
    auth: {
      getUser: mockPipelineState.getUser,
    },
    from: mockPipelineState.from,
    storage: {
      from: () => ({
        upload: mockPipelineState.storageUpload,
        remove: mockPipelineState.storageRemove,
        createSignedUrl: mockPipelineState.storageCreateSignedUrl,
      }),
    },
  },
}));

vi.mock('@/lib/pdf-extractor', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/pdf-extractor')>();
  return {
    ...actual,
    extractPdfPages: mockPipelineState.extractPdfPages,
  };
});

vi.mock('@/lib/pdf-ocr', () => ({
  runOcrOnPdf: mockPipelineState.runOcrOnPdf,
}));

import {
  createSignedDocumentUrl,
  deleteUserDocument,
  uploadAndProcessDocument,
} from '@/lib/documents-service';

function makePdfFile(
  bytes: Uint8Array | string = '%PDF-1.7\n1 0 obj\n<<>>\nendobj\n',
  name = 'contract.pdf',
  type = 'application/pdf',
): File {
  const payload = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  const copy = new Uint8Array(payload.byteLength);
  copy.set(payload);
  return new File([copy.buffer], name, { type });
}

describe('Phase 3 PDF validation', () => {
  it('accepts a valid non-empty PDF with %PDF- signature', async () => {
    const file = makePdfFile();
    const result = await validatePdfFile(file);
    expect(result.valid).toBe(true);
    expect(result.error).toBeNull();
    expect(result.checks.every((c) => c.passed)).toBe(true);
  });

  it('rejects renamed non-PDF executable/text files lacking %PDF- magic header', async () => {
    const file = makePdfFile('MZ\x90\x00not a pdf', 'spoofed.pdf', 'application/pdf');
    const result = await validatePdfFile(file);
    expect(result.valid).toBe(false);
    expect(result.checks.find((c) => c.id === 'magic')?.passed).toBe(false);
    expect(result.error).toMatch(/%PDF-/);
  });

  it('rejects wrong extension, wrong MIME type, empty file, and oversized file', async () => {
    const emptyBad = makePdfFile(new Uint8Array(0), 'notes.txt', 'text/plain');
    const res1 = await validatePdfFile(emptyBad);
    expect(res1.valid).toBe(false);
    expect(res1.checks.find((c) => c.id === 'extension')?.passed).toBe(false);
    expect(res1.checks.find((c) => c.id === 'mime')?.passed).toBe(false);
    expect(res1.checks.find((c) => c.id === 'size')?.passed).toBe(false);

    const validHeader = makePdfFile('%PDF-1.4\nbody', 'big.pdf', 'application/pdf');
    const res2 = await validatePdfFile(validHeader, 5);
    expect(res2.valid).toBe(false);
    expect(res2.checks.find((c) => c.id === 'size')?.passed).toBe(false);
    expect(MAX_FILE_SIZE_BYTES).toBe(25 * 1024 * 1024);
  });
});

describe('Phase 3 page-bounded chunker', () => {
  it('preserves strict page boundaries, skips empty pages, and indexes sequentially from 0', () => {
    const pages: ExtractedPage[] = [
      { pageNumber: 2, text: 'Page two content.', charCount: 17 },
      { pageNumber: 1, text: 'Page one content.', charCount: 17 },
      { pageNumber: 3, text: '   \n\t  ', charCount: 7 },
      { pageNumber: 4, text: 'Page four content.', charCount: 18 },
    ];

    const chunks = chunkExtractedPages(pages, { maxChars: 1200, overlapChars: 150 });
    expect(chunks).toEqual([
      { page_number: 1, chunk_index: 0, content: 'Page one content.' },
      { page_number: 2, chunk_index: 1, content: 'Page two content.' },
      { page_number: 4, chunk_index: 2, content: 'Page four content.' },
    ]);
  });

  it('splits long pages into overlapping chunks without crossing page boundaries', () => {
    const longPage = Array.from({ length: 12 }, (_, i) => `Sentence ${i + 1} with details.`).join(' ');
    const pages: ExtractedPage[] = [
      { pageNumber: 1, text: longPage, charCount: longPage.length },
      { pageNumber: 2, text: 'Second page isolated.', charCount: 21 },
    ];

    const chunks = chunkExtractedPages(pages, { maxChars: 120, overlapChars: 20 });
    const page1Chunks = chunks.filter((c) => c.page_number === 1);
    const page2Chunks = chunks.filter((c) => c.page_number === 2);

    expect(page1Chunks.length).toBeGreaterThan(1);
    expect(page2Chunks).toEqual([
      { page_number: 2, chunk_index: page1Chunks.length, content: 'Second page isolated.' },
    ]);
    chunks.forEach((chunk, index) => {
      expect(chunk.chunk_index).toBe(index);
    });
  });
});

describe('Phase 3 documents-service pipeline', () => {
  const userId = '11111111-1111-1111-1111-111111111111';

  beforeEach(() => {
    vi.clearAllMocks();
    mockPipelineState.getUser.mockResolvedValue({
      data: { user: { id: userId, email: 'user@documind.test' } },
      error: null,
    });
  });

  it('enforces Free Beta document count limit before extraction or upload', async () => {
    const existingDocs = Array.from({ length: 20 }, (_, i) => ({
      id: `doc-${i}`,
      size_bytes: 1000,
      page_count: 1,
      processing_status: 'ready',
    }));

    mockPipelineState.from.mockImplementation((table: string) => {
      if (table === 'documents') {
        return {
          select: () => ({
            eq: async () => ({ data: existingDocs, error: null }),
          }),
        };
      }
      if (table === 'usage_records') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({ data: [], error: null }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    await expect(
      uploadAndProcessDocument({
        file: makePdfFile(),
        userId,
      }),
    ).rejects.toThrow(/Free Beta limit reached/i);

    expect(mockPipelineState.extractPdfPages).not.toHaveBeenCalled();
    expect(mockPipelineState.storageUpload).not.toHaveBeenCalled();
  });

  it('prompts for Optional OCR when a scanned PDF is uploaded with enableOcr=false', async () => {
    mockPipelineState.from.mockImplementation((table: string) => {
      if (table === 'documents') {
        return {
          select: () => ({
            eq: async () => ({ data: [], error: null }),
          }),
        };
      }
      if (table === 'usage_records') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({ data: [], error: null }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    mockPipelineState.extractPdfPages.mockResolvedValue({
      pageCount: 1,
      pages: [{ pageNumber: 1, text: '', charCount: 0, usedOcr: false }],
      fullText: '',
      totalChars: 0,
      isLikelyScanned: true,
      metadata: { title: null, author: null },
    });

    await expect(
      uploadAndProcessDocument({
        file: makePdfFile(),
        userId,
        enableOcr: false,
      }),
    ).rejects.toThrow(/Optional OCR/i);

    expect(mockPipelineState.runOcrOnPdf).not.toHaveBeenCalled();
    expect(mockPipelineState.storageUpload).not.toHaveBeenCalled();
  });

  it('uploads PDF, runs lazy OCR when enabled, persists document & chunks, and marks ready', async () => {
    const insertedDoc = {
      id: 'doc-123',
      user_id: userId,
      name: 'contract.pdf',
      mime_type: 'application/pdf' as const,
      size_bytes: 30,
      page_count: 1,
      storage_path: `${userId}/doc-123/contract.pdf`,
      extracted_text: 'Scanned invoice #42',
      summary: null,
      processing_status: 'ready' as const,
      created_at: '2026-12-18T00:00:00.000Z',
      updated_at: '2026-12-18T00:00:00.000Z',
    };

    mockPipelineState.from.mockImplementation((table: string) => {
      if (table === 'documents') {
        return {
          select: () => ({
            eq: async () => ({ data: [], error: null }),
          }),
          insert: () => ({
            select: () => ({
              single: async () => ({ data: { ...insertedDoc, processing_status: 'processing' }, error: null }),
            }),
          }),
          update: () => ({
            eq: () => ({
              eq: () => ({
                select: () => ({
                  single: async () => ({ data: insertedDoc, error: null }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'usage_records') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({ data: [], error: null }),
            }),
          }),
        };
      }
      if (table === 'document_chunks') {
        return {
          insert: (rows: Array<Record<string, unknown>>) => ({
            select: async () => ({
              data: rows.map((r, i) => ({
                id: `chunk-${i}`,
                created_at: '2026-12-18T00:00:00.000Z',
                ...r,
              })),
              error: null,
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    mockPipelineState.extractPdfPages.mockResolvedValue({
      pageCount: 1,
      pages: [{ pageNumber: 1, text: '', charCount: 0, usedOcr: false }],
      fullText: '',
      totalChars: 0,
      isLikelyScanned: true,
      metadata: { title: null, author: null },
    });

    mockPipelineState.runOcrOnPdf.mockResolvedValue([
      { pageNumber: 1, text: 'Scanned invoice #42', charCount: 19, usedOcr: true },
    ]);

    mockPipelineState.storageUpload.mockResolvedValue({ error: null });

    const stages: string[] = [];
    const result = await uploadAndProcessDocument({
      file: makePdfFile(),
      userId,
      enableOcr: true,
      onProgress: (ev) => stages.push(ev.stage),
    });

    expect(mockPipelineState.runOcrOnPdf).toHaveBeenCalledTimes(1);
    expect(mockPipelineState.storageUpload).toHaveBeenCalledTimes(1);
    expect(result.usedOcr).toBe(true);
    expect(result.ocrPageCount).toBe(1);
    expect(result.document.processing_status).toBe('ready');
    expect(result.chunks).toHaveLength(1);
    expect(result.chunks[0].content).toBe('Scanned invoice #42');
    expect(stages).toContain('ocr');
    expect(stages.at(-1)).toBe('ready');
  });

  it('cleans up uploaded storage object when cancelled mid-save via AbortSignal', async () => {
    const controller = new AbortController();

    mockPipelineState.from.mockImplementation((table: string) => {
      if (table === 'documents') {
        return {
          select: () => ({
            eq: async () => ({ data: [], error: null }),
          }),
        };
      }
      if (table === 'usage_records') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({ data: [], error: null }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    mockPipelineState.extractPdfPages.mockResolvedValue({
      pageCount: 1,
      pages: [{ pageNumber: 1, text: 'Hello world', charCount: 11, usedOcr: false }],
      fullText: 'Hello world',
      totalChars: 11,
      isLikelyScanned: false,
      metadata: { title: null, author: null },
    });

    mockPipelineState.storageUpload.mockImplementation(async () => {
      controller.abort();
      return { error: null };
    });
    mockPipelineState.storageRemove.mockResolvedValue({ error: null });

    await expect(
      uploadAndProcessDocument({
        file: makePdfFile(),
        userId,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });

    expect(mockPipelineState.storageRemove).toHaveBeenCalledTimes(1);
  });

  it('deletes Storage object first then deletes Postgres document row', async () => {
    const callOrder: string[] = [];
    mockPipelineState.storageRemove.mockImplementation(async () => {
      callOrder.push('storage');
      return { error: null };
    });

    mockPipelineState.from.mockImplementation((table: string) => {
      if (table === 'documents') {
        return {
          delete: () => ({
            eq: () => ({
              eq: async () => {
                callOrder.push('db');
                return { error: null };
              },
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    await deleteUserDocument('doc-1', `${userId}/doc-1/contract.pdf`);
    expect(callOrder).toEqual(['storage', 'db']);
  });

  it('creates short-lived signed URLs and rejects blank paths', async () => {
    mockPipelineState.storageCreateSignedUrl.mockResolvedValue({
      data: { signedUrl: 'https://signed.example.test/doc.pdf?token=abc' },
      error: null,
    });

    const url = await createSignedDocumentUrl(`${userId}/doc-1/contract.pdf`, 300);
    expect(url).toBe('https://signed.example.test/doc.pdf?token=abc');
    expect(mockPipelineState.storageCreateSignedUrl).toHaveBeenCalledWith(
      `${userId}/doc-1/contract.pdf`,
      300,
    );

    await expect(createSignedDocumentUrl('   ')).rejects.toThrow(/valid storage path/i);
  });
});
