/** Formats an instant as HH:mm:ss in the event time zone. */
export function formatClock(epochMs: number | null, timeZone: string): string {
  if (epochMs === null) return '–';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(epochMs));
}

/** Running time finish − start, truncated to whole seconds (H:MM:SS). */
export function formatRunningTime(
  startMs: number | null,
  finishMs: number | null
): string {
  if (startMs === null || finishMs === null || finishMs < startMs) return '–';
  const total = Math.floor((finishMs - startMs) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${hours}:${pad(minutes)}:${pad(seconds)}`;
}

export function cardNumberFromTransponder(transponderId: string): string {
  return transponderId.startsWith('si:')
    ? transponderId.slice(3)
    : transponderId;
}

/** Duration in ms as H:MM:SS or M:SS, truncated to whole seconds. */
export function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '–';
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds)}`
    : `${minutes}:${pad(seconds)}`;
}

/** Statuses an organizer or referee sets; a readout never changes them. */
export const ORGANIZER_STATUSES = new Set([
  'NotCompeting',
  'Disqualified',
  'SportingWithdrawal',
  'DidNotEnter',
  'Cancelled',
  'Moved',
  'MovedUp',
]);

export type ReceiptTone = 'success' | 'error' | 'neutral';

export function receiptTone(status: string): ReceiptTone {
  if (status === 'OK') return 'success';
  return ORGANIZER_STATUSES.has(status) ? 'neutral' : 'error';
}
