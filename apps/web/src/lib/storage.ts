export const DOCUMENTS_BUCKET = 'documents' as const;

const MAX_FILENAME_LENGTH = 120;

function assertSafePathSegment(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`${label} is required to build a storage path.`);
  }
  if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) {
    throw new Error(`${label} contains invalid path characters.`);
  }
  return trimmed;
}

/**
 * Sanitizes a user-supplied filename into a safe single path segment.
 * Strips directory paths, traversal sequences, and unsafe characters while
 * preserving a readable stem and file extension.
 */
export function sanitizeStorageFilename(filename: string): string {
  const normalized = filename.replace(/\\/g, '/').trim();
  const baseName = normalized.split('/').pop() ?? '';
  const withoutTraversal = baseName.replace(/\.{2,}/g, '.');

  const lastDot = withoutTraversal.lastIndexOf('.');
  const rawStem = lastDot > 0 ? withoutTraversal.slice(0, lastDot) : withoutTraversal;
  const rawExt = lastDot > 0 ? withoutTraversal.slice(lastDot + 1) : '';

  const safeStem = rawStem
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '');

  const safeExt = rawExt.toLowerCase().replace(/[^a-z0-9]/g, '');
  const finalExt = safeExt || 'pdf';
  const maxStemLength = Math.max(8, MAX_FILENAME_LENGTH - finalExt.length - 1);
  const finalStem = (safeStem || 'document').slice(0, maxStemLength);

  return `${finalStem}.${finalExt}`;
}

/**
 * Builds a private Supabase Storage object key following `{user_id}/{document_id}/{filename}`.
 * Matches the Phase 2 storage RLS policy restricting folder[1] to `auth.uid()::text`.
 */
export function buildDocumentStoragePath(
  userId: string,
  documentId: string,
  filename: string,
): string {
  const safeUserId = assertSafePathSegment(userId, 'userId');
  const safeDocumentId = assertSafePathSegment(documentId, 'documentId');
  const safeFilename = sanitizeStorageFilename(filename);

  return `${safeUserId}/${safeDocumentId}/${safeFilename}`;
}
