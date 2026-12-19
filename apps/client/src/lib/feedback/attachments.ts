import { FEEDBACK_LIMITS } from '@repo/shared';

/**
 * Client-side attachment rules. They mirror the server allow-list (which
 * validates magic bytes); the client check only gives early, per-file errors.
 * SVG, HTML, archives, executables and office files are not accepted.
 */
const ALLOWED_TYPES: ReadonlyArray<{
  mime: string;
  extensions: readonly string[];
}> = [
  { mime: 'image/png', extensions: ['png'] },
  { mime: 'image/jpeg', extensions: ['jpg', 'jpeg'] },
  { mime: 'image/webp', extensions: ['webp'] },
  { mime: 'image/gif', extensions: ['gif'] },
  { mime: 'application/pdf', extensions: ['pdf'] },
  { mime: 'text/plain', extensions: ['txt', 'log'] },
];

export const ATTACHMENT_ACCEPT = ALLOWED_TYPES.flatMap(type =>
  type.extensions.map(extension => `.${extension}`)
).join(',');

export type AttachmentErrorReason = 'type' | 'size' | 'count' | 'empty';

export interface AttachmentItem {
  id: string;
  file: File;
  /** Set when the file is not acceptable; submission stays blocked. */
  error: AttachmentErrorReason | null;
}

let nextId = 0;

function extensionOf(name: string): string {
  const index = name.lastIndexOf('.');
  return index < 0 ? '' : name.slice(index + 1).toLowerCase();
}

/** True when both the extension and a non-empty MIME type are allowed. */
export function isAllowedAttachmentType(file: {
  name: string;
  type: string;
}): boolean {
  const extension = extensionOf(file.name);
  const entry = ALLOWED_TYPES.find(type => type.extensions.includes(extension));
  if (!entry) return false;
  // Browsers report '' for .log and sometimes for others; the server sniffs.
  return file.type === '' || file.type === entry.mime;
}

/**
 * Classifies one incoming file. `acceptedSoFar` is the number of valid files
 * already in the list (including a captured screenshot).
 */
export function classifyAttachment(
  file: File,
  acceptedSoFar: number
): AttachmentErrorReason | null {
  if (!isAllowedAttachmentType(file)) return 'type';
  if (file.size === 0) return 'empty';
  if (file.size > FEEDBACK_LIMITS.maxFileBytes) return 'size';
  if (acceptedSoFar >= FEEDBACK_LIMITS.maxFiles) return 'count';
  return null;
}

/**
 * Appends files to the list. Rejected files stay in the list with an error so
 * the user can see which one failed and remove it; nothing is sent until none
 * is left.
 */
export function addAttachments(
  current: readonly AttachmentItem[],
  incoming: readonly File[],
  reservedSlots = 0
): AttachmentItem[] {
  const next = [...current];
  let accepted =
    next.filter(item => item.error === null).length + reservedSlots;
  for (const file of incoming) {
    const error = classifyAttachment(file, accepted);
    if (error === null) accepted += 1;
    nextId += 1;
    next.push({ id: `attachment-${nextId}`, file, error });
  }
  return next;
}

export function totalAttachmentBytes(items: readonly AttachmentItem[]): number {
  return items
    .filter(item => item.error === null)
    .reduce((sum, item) => sum + item.file.size, 0);
}

export function hasAttachmentErrors(items: readonly AttachmentItem[]): boolean {
  return items.some(item => item.error !== null);
}

/** Human readable size, decimal units (kB, MB) as in the design. */
export function formatFileSize(bytes: number, locale?: string): string {
  const format = (value: number, digits: number) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(
      value
    );
  if (bytes < 1000) return `${format(bytes, 0)} B`;
  if (bytes < 1000 * 1000) return `${format(bytes / 1000, 0)} kB`;
  return `${format(bytes / (1000 * 1000), 1)} MB`;
}
