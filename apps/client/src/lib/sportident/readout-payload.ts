import {
  readoutKey,
  resolveHalfDayTime,
  SI_CARD_TIME_PRECISION_MS,
  toTimingReadout,
  type DecodedCard,
  type SiTimingTime,
} from '@repo/event-core';
import {
  timingReadoutRecordPayloadSchema,
  type TimingReadoutRecordPayload,
} from '@repo/shared';

/**
 * Offset of `timeZone` from UTC at `epochMs` in ms (positive east of UTC),
 * from the IANA database built into the browser.
 */
export function timezoneOffsetMs(timeZone: string, epochMs: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(epochMs));
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find(part => part.type === type)?.value ?? 0);
  const local = Date.UTC(
    value('year'),
    value('month') - 1,
    value('day'),
    value('hour'),
    value('minute'),
    value('second')
  );
  return local - Math.floor(epochMs / 1000) * 1000;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text)
  );
  return [...new Uint8Array(digest)]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
}

export interface ReadoutPayloadOptions {
  readAtMs: number;
  /** Event zero time: SI 12-hour times are resolved around it. */
  referenceEpochMs: number;
  timeZone: string;
  deviceId: string;
}

export class InvalidReadoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidReadoutError';
  }
}

const time = (value: SiTimingTime | null) =>
  value === null ? null : { timeMs: value.timeMs, ambiguous: value.ambiguous };

/**
 * Builds the `timing.readout.record` payload: resolved times, punches and
 * the content hash only. Card-holder data never leaves the decoder.
 */
export async function buildReadoutPayload(
  decoded: DecodedCard,
  options: ReadoutPayloadOptions
): Promise<TimingReadoutRecordPayload> {
  const offset = timezoneOffsetMs(options.timeZone, options.referenceEpochMs);
  const readout = toTimingReadout(decoded, {
    deviceId: options.deviceId,
    readAtMs: options.readAtMs,
    resolve: (secondsOfHalfDay, pm) => {
      const resolved = resolveHalfDayTime(
        secondsOfHalfDay,
        pm,
        options.referenceEpochMs,
        offset
      );
      return { timeMs: resolved.timeMs, ambiguous: resolved.ambiguous };
    },
  });
  const candidate = {
    transponderId: readout.transponderId,
    readAtMs: options.readAtMs,
    contentHash: await sha256Hex(readoutKey(decoded)),
    evidence: {
      cardType: readout.cardType,
      start: time(readout.start),
      finish: time(readout.finish),
      check: time(readout.check),
      punches: readout.punches.map(punch => ({
        controlCode: punch.controlCode,
        timeMs: punch.timeMs,
        ambiguous: punch.ambiguous,
      })),
      truncated: readout.truncated,
      precisionMs: SI_CARD_TIME_PRECISION_MS,
      rawEvidenceRef: null,
      ...(decoded.battery && { battery: decoded.battery }),
    },
  };
  const parsed = timingReadoutRecordPayloadSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new InvalidReadoutError(
      parsed.error.issues
        .map(issue => `${issue.path.join('.')}: ${issue.message}`)
        .join('; ')
    );
  }
  return parsed.data;
}
