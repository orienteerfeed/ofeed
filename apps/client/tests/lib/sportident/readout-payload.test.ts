import type { DecodedCard } from '@repo/event-core';
import { timingReadoutRecordPayloadSchema } from '@repo/shared';
import { describe, expect, it } from 'vitest';

import {
  buildReadoutPayload,
  InvalidReadoutError,
  sha256Hex,
  timezoneOffsetMs,
} from '@/lib/sportident/readout-payload';

const record = (
  secondsOfHalfDay: number | null,
  pm: boolean | null,
  code: number | null = null
) => ({
  code,
  secondsOfHalfDay,
  pm,
  dayOfWeek: null,
  weekCounter: null,
  ptdHighBit: false,
  cnRaw: null,
  subsecond256: null,
});

function decoded(overrides: Partial<DecodedCard> = {}): DecodedCard {
  return {
    cardNumber: 8001234,
    cardType: 'SI8',
    startRaw: record(36_000, false), // 10:00:00
    finishRaw: record(1_200, true), // 12:20:00
    checkRaw: null,
    clearRaw: null,
    punches: [{ ...record(37_000, false, 31), code: 31 }],
    punchCount: 1,
    truncated: false,
    ...overrides,
  } as DecodedCard;
}

// 2026-12-12 09:00 Europe/Prague (UTC+1) as event zero time.
const ZERO = Date.UTC(2026, 11, 12, 8, 0, 0);

describe('timezoneOffsetMs', () => {
  it('follows daylight saving time from the IANA database', () => {
    expect(timezoneOffsetMs('Europe/Prague', ZERO)).toBe(3_600_000);
    expect(timezoneOffsetMs('Europe/Prague', Date.UTC(2026, 6, 1, 8))).toBe(
      7_200_000
    );
    expect(timezoneOffsetMs('UTC', ZERO)).toBe(0);
    expect(timezoneOffsetMs('America/New_York', ZERO)).toBe(-18_000_000);
  });
});

describe('buildReadoutPayload', () => {
  it('sends the SIAC battery only when the reader reported it', async () => {
    const options = {
      readAtMs: ZERO,
      referenceEpochMs: ZERO,
      timeZone: 'UTC',
      deviceId: 'web-1',
    };
    const battery = { voltageMv: 2980, low: null, batteryDate: '2024-02-12' };
    const siac = await buildReadoutPayload(decoded({ battery }), options);
    expect(siac.evidence.battery).toEqual(battery);
    const other = await buildReadoutPayload(decoded(), options);
    expect(other.evidence).not.toHaveProperty('battery');
  });

  it('resolves 12-hour card times in the event time zone and validates the payload', async () => {
    const payload = await buildReadoutPayload(decoded(), {
      readAtMs: ZERO + 4 * 3_600_000,
      referenceEpochMs: ZERO,
      timeZone: 'Europe/Prague',
      deviceId: 'web-1',
    });
    expect(timingReadoutRecordPayloadSchema.safeParse(payload).success).toBe(
      true
    );
    expect(payload.transponderId).toBe('si:8001234');
    expect(payload.evidence.start).toEqual({
      timeMs: Date.UTC(2026, 11, 12, 9, 0, 0),
      ambiguous: false,
    });
    expect(payload.evidence.finish?.timeMs).toBe(
      Date.UTC(2026, 11, 12, 11, 20, 0)
    );
    expect(payload.evidence.punches).toEqual([
      {
        controlCode: 31,
        timeMs: Date.UTC(2026, 11, 12, 9, 16, 40),
        ambiguous: false,
      },
    ]);
    expect(payload.evidence.precisionMs).toBe(1000);
    expect(payload.contentHash).toMatch(/^[0-9a-f]{64}$/);
    // No card-holder or raw block data in the payload.
    expect(JSON.stringify(payload)).not.toMatch(/rawBlocks|cardHolder/);
  });

  it('gives the same content hash for a re-read of the same card', async () => {
    const options = {
      readAtMs: ZERO,
      referenceEpochMs: ZERO,
      timeZone: 'UTC',
      deviceId: 'a',
    };
    const first = await buildReadoutPayload(decoded(), options);
    const second = await buildReadoutPayload(decoded(), {
      ...options,
      readAtMs: ZERO + 60_000,
      deviceId: 'b',
    });
    const other = await buildReadoutPayload(
      decoded({ finishRaw: record(1_201, true) }),
      options
    );
    expect(second.contentHash).toBe(first.contentHash);
    expect(other.contentHash).not.toBe(first.contentHash);
  });

  it('rejects readouts the server contract would reject', async () => {
    await expect(
      buildReadoutPayload(
        decoded({
          punches: [{ ...record(37_000, false, 0), code: 0 }],
        } as Partial<DecodedCard>),
        {
          readAtMs: ZERO,
          referenceEpochMs: ZERO,
          timeZone: 'UTC',
          deviceId: 'a',
        }
      )
    ).rejects.toBeInstanceOf(InvalidReadoutError);
  });

  it('hashes with SHA-256', async () => {
    expect(await sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
  });
});
