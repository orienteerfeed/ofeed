import { FEEDBACK_LIMITS, type FeedbackAttachmentType } from '@repo/shared';

const EXTENSION_BY_TYPE: Record<FeedbackAttachmentType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
};

function startsWith(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  return signature.every((value, index) => bytes[offset + index] === value);
}

// Known binary containers are refused explicitly, even when the bytes happen to be valid UTF-8.
const BINARY_SIGNATURES: readonly (readonly number[])[] = [
  [0x4d, 0x5a], // MZ (PE/DOS executable)
  [0x7f, 0x45, 0x4c, 0x46], // ELF
  [0x50, 0x4b, 0x03, 0x04], // ZIP, OOXML, JAR
  [0x50, 0x4b, 0x05, 0x06], // empty ZIP
  [0x1f, 0x8b], // gzip
  [0x52, 0x61, 0x72, 0x21], // RAR
  [0x37, 0x7a, 0xbc, 0xaf], // 7z
  [0xca, 0xfe, 0xba, 0xbe], // Mach-O fat / Java class
  [0xcf, 0xfa, 0xed, 0xfe], // Mach-O 64
  [0x23, 0x21], // #! script
];

function isPlainText(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;
  if (BINARY_SIGNATURES.some((signature) => startsWith(bytes, signature))) return false;
  // C0 controls other than tab, LF, FF, CR and ESC (ANSI colours in logs) mean binary data.
  for (const byte of bytes) {
    if (
      byte < 0x20 &&
      byte !== 0x09 &&
      byte !== 0x0a &&
      byte !== 0x0c &&
      byte !== 0x0d &&
      byte !== 0x1b
    ) {
      return false;
    }
  }
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/**
 * Detects the content type from magic bytes only. The client MIME type and the
 * extension are never consulted. Returns null for anything not allow-listed
 * (SVG, HTML, archives, executables, ...). Text must be valid UTF-8 without NUL.
 */
export function sniffAttachmentType(bytes: Uint8Array): FeedbackAttachmentType | null {
  if (bytes.length === 0) return null;
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && // RIFF
    startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8) // WEBP
  ) {
    return 'image/webp';
  }
  if (
    startsWith(bytes, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) ||
    startsWith(bytes, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
  ) {
    return 'image/gif';
  }
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf'; // %PDF-
  if (isPlainText(bytes)) {
    // Text that is really markup must not be accepted as a log file.
    const head = new TextDecoder().decode(bytes.subarray(0, 512)).trimStart().toLowerCase();
    if (head.startsWith('<')) return null;
    return 'text/plain';
  }
  return null;
}

/**
 * Basename only, no path separators or control characters, bounded length,
 * extension derived from the detected type (never from the client name).
 */
export function sanitizeAttachmentFilename(
  rawName: string,
  type: FeedbackAttachmentType,
  index: number,
): string {
  const extension = EXTENSION_BY_TYPE[type];
  const base = rawName.split(/[\\/]/).pop() ?? '';
  const withoutExtension = base.replace(/\.[^.]*$/, '');
  const cleaned = withoutExtension
    .replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, '')
    .replace(/[<>:"|?*\\/]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  const stem = cleaned.length > 0 ? cleaned : `attachment-${index + 1}`;
  const maxStem = FEEDBACK_LIMITS.filenameMax - extension.length - 1;
  return `${stem.slice(0, maxStem)}.${extension}`;
}
