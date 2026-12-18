import { MAX_FILE_SIZE_BYTES } from '@/types/documents';

const PDF_MAGIC_BYTES = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // %PDF-

export type PdfValidationCheckId = 'extension' | 'mime' | 'size' | 'magic';

export interface PdfValidationCheck {
  id: PdfValidationCheckId;
  label: string;
  passed: boolean;
  detail: string;
}

export interface PdfValidationResult {
  valid: boolean;
  checks: PdfValidationCheck[];
  error: string | null;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatMagicPreview(bytes: Uint8Array): string {
  if (bytes.length === 0) return '(empty)';
  return Array.from(bytes)
    .map((b) => (b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : `0x${b.toString(16).padStart(2, '0')}`))
    .join('');
}

async function readFileSliceBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }

  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read file bytes as ArrayBuffer.'));
      }
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error('FileReader failed to read file header.'));
    };
    reader.readAsArrayBuffer(blob);
  });
}

/**
 * Validates that a browser File is a non-empty PDF within the configured size limit
 * and begins with the `%PDF-` magic byte header.
 */
export async function validatePdfFile(
  file: File,
  maxFileSizeBytes = MAX_FILE_SIZE_BYTES,
): Promise<PdfValidationResult> {
  const hasPdfExtension = file.name.trim().toLowerCase().endsWith('.pdf');
  const normalizedMime = file.type.trim().toLowerCase();
  const hasPdfMime = normalizedMime === 'application/pdf';
  const isNonEmpty = file.size > 0;
  const withinMaxSize = file.size <= maxFileSizeBytes;
  const sizePassed = isNonEmpty && withinMaxSize;

  let magicPassed = false;
  let magicDetail = 'Could not read file header';

  try {
    const headerBuffer = await readFileSliceBuffer(file.slice(0, 5));
    const headerBytes = new Uint8Array(headerBuffer);
    magicPassed =
      headerBytes.length === 5 &&
      PDF_MAGIC_BYTES.every((expectedByte, index) => headerBytes[index] === expectedByte);
    const preview = formatMagicPreview(headerBytes);
    magicDetail = magicPassed
      ? 'Signature %PDF- verified in first 5 bytes'
      : `Expected %PDF-, found "${preview}"`;
  } catch {
    magicPassed = false;
    magicDetail = 'Failed to read first 5 bytes of the file';
  }

  const checks: PdfValidationCheck[] = [
    {
      id: 'extension',
      label: '.pdf extension',
      passed: hasPdfExtension,
      detail: hasPdfExtension ? 'Filename ends with .pdf' : 'Filename must end with .pdf',
    },
    {
      id: 'mime',
      label: 'application/pdf MIME type',
      passed: hasPdfMime,
      detail: hasPdfMime
        ? 'MIME type is application/pdf'
        : `Expected application/pdf, got "${file.type || '(empty)'}"`,
    },
    {
      id: 'size',
      label: `Non-empty and <= ${formatBytes(maxFileSizeBytes)}`,
      passed: sizePassed,
      detail: !isNonEmpty
        ? 'File is empty (0 bytes)'
        : withinMaxSize
          ? `File size is ${formatBytes(file.size)}`
          : `File size (${formatBytes(file.size)}) exceeds the ${formatBytes(maxFileSizeBytes)} limit`,
    },
    {
      id: 'magic',
      label: '%PDF- header signature',
      passed: magicPassed,
      detail: magicDetail,
    },
  ];

  const failedDetails = checks.filter((check) => !check.passed).map((check) => check.detail);
  const valid = failedDetails.length === 0;

  return {
    valid,
    checks,
    error: valid ? null : failedDetails.join('; '),
  };
}
