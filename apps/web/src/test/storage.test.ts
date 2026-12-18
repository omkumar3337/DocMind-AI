import { describe, expect, it } from 'vitest';
import {
  buildDocumentStoragePath,
  DOCUMENTS_BUCKET,
  sanitizeStorageFilename,
} from '@/lib/storage';

describe('storage path helpers', () => {
  it('uses the private documents bucket name', () => {
    expect(DOCUMENTS_BUCKET).toBe('documents');
  });

  it('builds a scoped {user_id}/{document_id}/{filename} storage key', () => {
    const key = buildDocumentStoragePath(
      '11111111-1111-1111-1111-111111111111',
      '22222222-2222-2222-2222-222222222222',
      'Q4 Financial Report (Final).PDF',
    );
    expect(key).toBe(
      '11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222/Q4-Financial-Report-Final.pdf',
    );
  });

  it('strips directory paths and traversal sequences from filenames', () => {
    expect(sanitizeStorageFilename('../../etc/passwd/../../secret report.pdf')).toBe(
      'secret-report.pdf',
    );
    expect(sanitizeStorageFilename('C:\\fakepath\\invoice #102.pdf')).toBe('invoice-102.pdf');
    expect(sanitizeStorageFilename('   ')).toBe('document.pdf');
  });

  it('rejects empty or unsafe userId/documentId segments', () => {
    expect(() => buildDocumentStoragePath('', 'doc-1', 'file.pdf')).toThrow(/userId/i);
    expect(() => buildDocumentStoragePath('user/1', 'doc-1', 'file.pdf')).toThrow(/invalid/i);
    expect(() => buildDocumentStoragePath('user-1', '../doc', 'file.pdf')).toThrow(/invalid/i);
  });
});
