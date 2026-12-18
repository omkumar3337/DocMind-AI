import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import DocumentsPage from '@/pages/DocumentsPage';
import DocumentWorkspacePage from '@/pages/DocumentWorkspacePage';
import UsagePage from '@/pages/UsagePage';
import type {
  DocumentChunkRecord,
  DocumentRecord,
  DocumentUsageSummary,
} from '@/types/documents';
import { FREE_BETA_LIMITS } from '@/types/documents';

const mockUiState = vi.hoisted(() => ({
  listUserDocuments: vi.fn(),
  deleteUserDocument: vi.fn(),
  getDocumentWithChunks: vi.fn(),
  createSignedDocumentUrl: vi.fn(),
  getUserDocumentUsage: vi.fn(),
  sendGroundedChat: vi.fn(),
  summarizeDocument: vi.fn(),
  extractDocumentStructured: vi.fn(),
  embedDocumentChunks: vi.fn(),
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: '11111111-1111-1111-1111-111111111111',
      email: 'alice@documind.test',
      user_metadata: { full_name: 'Alice' },
    },
    profile: {
      id: '11111111-1111-1111-1111-111111111111',
      full_name: 'Alice',
      email: 'alice@documind.test',
      created_at: '2026-12-18T00:00:00.000Z',
      updated_at: '2026-12-18T00:00:00.000Z',
    },
    session: { access_token: 'tok' },
    loading: false,
    configError: null,
    isRecoveryMode: false,
    signIn: vi.fn(),
    signUp: vi.fn(),
    signOut: vi.fn(),
    requestPasswordReset: vi.fn(),
    updatePassword: vi.fn(),
    updateProfileName: vi.fn(),
    refreshProfile: vi.fn(),
  }),
}));

vi.mock('@/lib/documents-service', () => ({
  listUserDocuments: mockUiState.listUserDocuments,
  deleteUserDocument: mockUiState.deleteUserDocument,
  getDocumentWithChunks: mockUiState.getDocumentWithChunks,
  createSignedDocumentUrl: mockUiState.createSignedDocumentUrl,
  getUserDocumentUsage: mockUiState.getUserDocumentUsage,
}));

vi.mock('@/lib/worker-api', () => ({
  WorkerApiError: class extends Error {},
  sendGroundedChat: mockUiState.sendGroundedChat,
  summarizeDocument: mockUiState.summarizeDocument,
  extractDocumentStructured: mockUiState.extractDocumentStructured,
  embedDocumentChunks: mockUiState.embedDocumentChunks,
}));

const sampleDocs: DocumentRecord[] = [
  {
    id: 'doc-alpha',
    user_id: '11111111-1111-1111-1111-111111111111',
    name: 'Alpha Lease Agreement.pdf',
    mime_type: 'application/pdf',
    size_bytes: 204800,
    page_count: 2,
    storage_path: '11111111-1111-1111-1111-111111111111/doc-alpha/Alpha-Lease-Agreement.pdf',
    extracted_text: 'Lease clause one. Renewal deadline is Jan 15.',
    summary: null,
    processing_status: 'ready',
    created_at: '2026-12-18T10:00:00.000Z',
    updated_at: '2026-12-18T10:00:00.000Z',
  },
  {
    id: 'doc-beta',
    user_id: '11111111-1111-1111-1111-111111111111',
    name: 'Beta Tax Receipt.pdf',
    mime_type: 'application/pdf',
    size_bytes: 102400,
    page_count: 1,
    storage_path: '11111111-1111-1111-1111-111111111111/doc-beta/Beta-Tax-Receipt.pdf',
    extracted_text: 'Tax receipt total $450.',
    summary: null,
    processing_status: 'ready',
    created_at: '2026-12-17T10:00:00.000Z',
    updated_at: '2026-12-17T10:00:00.000Z',
  },
];

const sampleChunks: DocumentChunkRecord[] = [
  {
    id: 'c-1',
    document_id: 'doc-alpha',
    user_id: '11111111-1111-1111-1111-111111111111',
    page_number: 1,
    chunk_index: 0,
    content: 'Page one lease terms and tenant obligations.',
    created_at: '2026-12-18T10:00:00.000Z',
  },
  {
    id: 'c-2',
    document_id: 'doc-alpha',
    user_id: '11111111-1111-1111-1111-111111111111',
    page_number: 2,
    chunk_index: 1,
    content: 'Page two renewal deadline is January 15.',
    created_at: '2026-12-18T10:00:00.000Z',
  },
];

describe('Phase 3 UI pages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('DocumentsPage loads documents, filters by search, and deletes with confirmation', async () => {
    mockUiState.listUserDocuments.mockResolvedValue(sampleDocs);
    mockUiState.deleteUserDocument.mockResolvedValue(undefined);

    render(
      <MemoryRouter initialEntries={['/documents']}>
        <Routes>
          <Route path="/documents" element={<DocumentsPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Alpha Lease Agreement.pdf')).toBeInTheDocument();
    expect(screen.getByText('Beta Tax Receipt.pdf')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter documents'), { target: { value: 'Alpha' } });
    expect(screen.getByText('Alpha Lease Agreement.pdf')).toBeInTheDocument();
    expect(screen.queryByText('Beta Tax Receipt.pdf')).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Delete Alpha Lease Agreement.pdf'));
    expect(await screen.findByText(/Delete Document Permanently/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Delete Forever/i }));

    await waitFor(() => {
      expect(mockUiState.deleteUserDocument).toHaveBeenCalledWith(
        'doc-alpha',
        sampleDocs[0].storage_path,
      );
    });

    await waitFor(() => {
      expect(screen.queryByText('Alpha Lease Agreement.pdf')).not.toBeInTheDocument();
    });
  });

  it('DocumentWorkspacePage renders active-page chunks, searches matches, and lazily requests signed PDF preview', async () => {
    mockUiState.getDocumentWithChunks.mockResolvedValue({
      document: sampleDocs[0],
      chunks: sampleChunks,
    });
    mockUiState.createSignedDocumentUrl.mockResolvedValue(
      'https://signed.example.test/alpha.pdf?token=xyz',
    );

    render(
      <MemoryRouter initialEntries={['/documents/doc-alpha']}>
        <Routes>
          <Route path="/documents/:id" element={<DocumentWorkspacePage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', { name: 'Alpha Lease Agreement.pdf' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Page one lease terms/i)).toBeInTheDocument();
    expect(screen.queryByText(/Page two renewal deadline/i)).not.toBeInTheDocument();
    expect(mockUiState.createSignedDocumentUrl).not.toHaveBeenCalled();

    // Search within document finds match on page 2 and jumps there
    fireEvent.change(screen.getByLabelText('Search within document'), {
      target: { value: 'renewal' },
    });
    expect(await screen.findByText(/1 match/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /p\.2 \(1\)/i }));

    expect(await screen.findByText(/renewal/i)).toBeInTheDocument();
    expect(screen.queryByText(/Page one lease terms/i)).not.toBeInTheDocument();

    // Phase 4 Workers AI Chat works with clickable page citations
    mockUiState.sendGroundedChat.mockResolvedValue({
      conversationId: 'conv-1',
      userMessageId: 'u-1',
      assistantMessageId: 'a-1',
      answer: 'The renewal deadline is January 15 [Alpha Lease Agreement.pdf, p.2].',
      sources: [
        {
          chunkId: 'c-2',
          documentId: 'doc-alpha',
          documentName: 'Alpha Lease Agreement.pdf',
          pageNumber: 2,
          chunkIndex: 1,
          similarity: 0.92,
          excerpt: 'Page two renewal deadline is January 15.',
        },
      ],
      model: '@cf/meta/llama-3.1-8b-instruct-fast',
      estimatedNeurons: 19,
      retrievalMode: 'vector',
      autoEmbeddedChunks: 0,
    });

    fireEvent.change(screen.getByLabelText('Ask a question about this document'), {
      target: { value: 'When is the renewal?' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Ask AI/i }));
    expect(
      await screen.findByText(/The renewal deadline is January 15/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /p\.2 \(#1\)/i })).toBeInTheDocument();

    // Switching to PDF Preview lazily requests the signed URL
    fireEvent.click(screen.getByRole('tab', { name: /PDF Preview/i }));
    await waitFor(() => {
      expect(mockUiState.createSignedDocumentUrl).toHaveBeenCalledWith(
        sampleDocs[0].storage_path,
        300,
      );
    });
    expect(await screen.findByTitle(/PDF preview of Alpha Lease Agreement\.pdf/i)).toHaveAttribute(
      'src',
      'https://signed.example.test/alpha.pdf?token=xyz',
    );
  });

  it('UsagePage renders live Supabase usage metrics alongside Free-Beta pause policy', async () => {
    const usageSummary: DocumentUsageSummary = {
      documentCount: 3,
      totalSizeBytes: 5 * 1024 * 1024,
      totalPages: 24,
      statusCounts: { queued: 0, processing: 0, ready: 3, error: 0 },
      limits: FREE_BETA_LIMITS,
      remainingDocuments: 17,
      remainingStorageBytes: 95 * 1024 * 1024,
      aiNeuronsUsed24h: 42,
      usageTelemetry: {
        document_upload: 3,
        ai_summary: 22,
        ai_chat: 18,
        ai_extract: 0,
        ai_embed: 2,
        ocr_page: 0,
        processing_failure: 0,
      },
      usageTelemetry24h: {
        document_upload: 2,
        ai_summary: 22,
        ai_chat: 18,
        ai_extract: 0,
        ai_embed: 2,
        ocr_page: 0,
        processing_failure: 0,
      },
    };
    mockUiState.getUserDocumentUsage.mockResolvedValue(usageSummary);

    render(
      <MemoryRouter initialEntries={['/usage']}>
        <Routes>
          <Route path="/usage" element={<UsagePage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Free-Beta Usage Policy/i)).toBeInTheDocument();
    expect(screen.getByText(/17 remaining/i)).toBeInTheDocument();
    expect(screen.getByText(/9,958 remaining/i)).toBeInTheDocument();
    expect(screen.getAllByText(/5\.00 MB/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/10,000 Neurons/i).length).toBeGreaterThan(0);
  });
});
