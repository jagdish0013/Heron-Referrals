import { AppError } from '../common/errors.js';

export function validateUploadedPdf(buffer: Buffer, maxSizeBytes: number): void {
  if (buffer.length === 0) {
    throw new AppError('Uploaded PDF file is empty', 400, 'INVALID_PDF');
  }

  if (buffer.length > maxSizeBytes) {
    throw new AppError(
      `PDF file exceeds maximum allowed size of ${String(Math.round(maxSizeBytes / (1024 * 1024)))} MB`,
      400,
      'FILE_TOO_LARGE',
    );
  }

  const headerSlice = buffer.subarray(0, Math.min(buffer.length, 1024)).toString('latin1');
  if (!headerSlice.includes('%PDF-')) {
    throw new AppError('Uploaded file is not a valid PDF document', 400, 'INVALID_PDF');
  }

  const tailStart = Math.max(0, buffer.length - 2048);
  const tailSlice = buffer.subarray(tailStart).toString('latin1');
  const fullLatin1 = buffer.toString('latin1');

  if (!tailSlice.includes('%%EOF') || !fullLatin1.includes('obj')) {
    throw new AppError('Uploaded PDF appears malformed or truncated', 400, 'INVALID_PDF');
  }
}
