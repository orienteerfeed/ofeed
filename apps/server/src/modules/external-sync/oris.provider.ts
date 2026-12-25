import { z } from 'zod';

import {
  buildOrisUrl,
  ExternalImportError,
  fetchExternalPayload,
} from '../event/event.import.service.js';
import { normalizeCountryAlpha3 } from '../../utils/country-code.js';

/**
 * ORIS read adapter for synchronization (ADR 0021).
 *
 * Field names follow the observed `getEventEntries` / `getEvent` JSON
 * responses: the public ORIS documentation lists methods and parameters but
 * no response fields. Any entry that does not validate makes the whole
 * response invalid, so nothing is planned or archived from partial data.
 */
export class OrisResponseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OrisResponseError';
  }
}

const ORIS_TIMEOUT_MS = 20_000;
const digits = z.string().regex(/^\d{1,12}$/);
const text = (max: number) => z.string().max(max);

const looseText = z.union([z.string(), z.number()]).nullable().optional();
/** ORIS uses `[]` for an absent nested object. */
const nestedRecord = <T extends z.ZodRawShape>(shape: T) =>
  z
    .union([z.object(shape).passthrough(), z.array(z.unknown())])
    .nullable()
    .optional();

const orisEntrySchema = z
  .object({
    ID: digits,
    ClassID: digits,
    RegNo: text(32).nullable().optional(),
    FirstName: text(191),
    LastName: text(191),
    SI: z.string().max(12).nullable().optional(),
    Licence: z.string().max(4).nullable().optional(),
    ClubID: looseText,
    Nationality: looseText,
  })
  .passthrough();

const orisClassSchema = z
  .object({
    ID: digits,
    Name: text(191).refine((value) => value.trim().length > 0, 'empty class name'),
    Distance: looseText,
    Climbing: looseText,
    Controls: looseText,
    Fee: looseText,
    ClassDefinition: nestedRecord({
      AgeFrom: looseText,
      AgeTo: looseText,
      Gender: looseText,
    }),
  })
  .passthrough();

const orisEventSchema = z
  .object({
    ID: digits,
    Name: text(500),
    Date: looseText,
    StartTime: looseText,
    Place: looseText,
    GPSLat: looseText,
    GPSLon: looseText,
    Ranking: looseText,
    RankingKoef: looseText,
    Org1: nestedRecord({ Name: looseText }),
  })
  .passthrough();

/** ORIS returns an object keyed `Entry_<id>` / `Class_<id>`, or [] when empty. */
const keyedOrEmpty = <T extends z.ZodType>(item: T) =>
  z.union([z.record(z.string(), item), z.array(z.never()).length(0)]);

const envelope = <T extends z.ZodType>(data: T) =>
  z.object({ Status: z.literal('OK'), Data: data }).passthrough();

export interface OrisCompetitorRecord {
  externalId: string;
  /** ORIS club id, resolved to a club abbreviation by the service. */
  clubExternalId: string | null;
  fields: {
    firstname: string;
    lastname: string;
    registration: string;
    card: number | null;
    classExternalId: string;
    license: string | null;
    nationality: string | null;
  };
}

export interface OrisClassRecord {
  externalId: string;
  fields: {
    name: string;
    /** Metres; ORIS gives kilometres. */
    length: number | null;
    climb: number | null;
    controlsCount: number | null;
    fee: number | null;
    minAge: number | null;
    maxAge: number | null;
    sex: 'M' | 'F' | 'B';
  };
}

export interface OrisEventRecord {
  externalId: string;
  name: string;
  organizer: string | null;
  location: string | null;
  latitude: number | null;
  longitude: number | null;
  ranking: boolean;
  coefRanking: number | null;
  /** Local date `YYYY-MM-DD` and time `HH:MM[:SS]` in the event time zone. */
  date: string | null;
  startTime: string | null;
}

function cardNumber(value: string | null | undefined): number | null {
  const trimmed = (value ?? '').trim();
  if (!/^[1-9]\d{0,9}$/.test(trimmed)) return null;
  const card = Number(trimmed);
  return card <= 4_294_967_295 ? card : null;
}

function str(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function num(value: string | number | null | undefined): number | null {
  const text = str(value);
  if (text === null) return null;
  const parsed = Number(text.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

/** ORIS writes 0 for an unknown distance, climb or control count. */
function positiveInt(value: number | null): number | null {
  return value !== null && value > 0 ? Math.round(value) : null;
}

function record<T>(value: T | unknown[] | null | undefined): T | null {
  return value && !Array.isArray(value) ? (value as T) : null;
}

function describe(error: z.ZodError): string {
  return error.issues
    .slice(0, 3)
    .map((issue) => `${issue.path.map(String).join('.') || 'response'}: ${issue.message}`)
    .join('; ');
}

export function parseOrisEntries(payload: unknown): OrisCompetitorRecord[] {
  const parsed = envelope(keyedOrEmpty(orisEntrySchema)).safeParse(payload);
  if (!parsed.success) {
    throw new OrisResponseError(`Invalid ORIS entries response: ${describe(parsed.error)}`);
  }
  const data = parsed.data.Data;
  const entries = Array.isArray(data) ? [] : Object.values(data);
  return entries.map((entry) => {
    const clubId = str(entry.ClubID);
    return {
      externalId: entry.ID,
      clubExternalId: clubId && clubId !== '0' ? clubId : null,
      fields: {
        firstname: entry.FirstName.trim(),
        lastname: entry.LastName.trim(),
        // Competitor.registration is VARCHAR(10); ORIS RegNo is e.g. ABC1234.
        registration: (entry.RegNo ?? '').trim().slice(0, 10),
        card: cardNumber(entry.SI),
        classExternalId: entry.ClassID,
        license: (entry.Licence ?? '').trim().slice(0, 1) || null,
        nationality: normalizeCountryAlpha3(str(entry.Nationality)),
      },
    };
  });
}

function parseClass(item: z.infer<typeof orisClassSchema>): OrisClassRecord {
  const definition = record<{ AgeFrom?: unknown; AgeTo?: unknown; Gender?: unknown }>(
    item.ClassDefinition,
  );
  const minAge = num(definition?.AgeFrom as string | null | undefined);
  const maxAge = num(definition?.AgeTo as string | null | undefined);
  const gender = str(definition?.Gender as string | null | undefined)?.toUpperCase();
  const distanceKm = num(item.Distance);
  return {
    externalId: item.ID,
    fields: {
      name: item.Name.trim(),
      length: positiveInt(distanceKm === null ? null : distanceKm * 1000),
      climb: positiveInt(num(item.Climbing)),
      controlsCount: positiveInt(num(item.Controls)),
      fee: num(item.Fee),
      // ORIS uses 0 and 99 as open bounds.
      minAge: minAge !== null && minAge > 0 ? Math.round(minAge) : null,
      maxAge: maxAge !== null && maxAge > 0 && maxAge < 99 ? Math.round(maxAge) : null,
      sex: gender === 'F' ? 'F' : gender === 'M' ? 'M' : 'B',
    },
  };
}

export interface OrisEventDetail {
  event: OrisEventRecord;
  classes: OrisClassRecord[];
}

export function parseOrisEvent(payload: unknown): OrisEventDetail {
  const parsed = envelope(
    orisEventSchema.extend({ Classes: keyedOrEmpty(orisClassSchema) }),
  ).safeParse(payload);
  if (!parsed.success) {
    throw new OrisResponseError(`Invalid ORIS event response: ${describe(parsed.error)}`);
  }
  const data = parsed.data.Data;
  const latitude = num(data.GPSLat);
  const longitude = num(data.GPSLon);
  const date = str(data.Date);
  const startTime = str(data.StartTime);
  return {
    event: {
      externalId: data.ID,
      name: data.Name.trim(),
      organizer: str(record<{ Name?: string | number | null }>(data.Org1)?.Name),
      location: str(data.Place),
      // 0/0 means "no position" in ORIS.
      latitude: latitude && longitude ? latitude : null,
      longitude: latitude && longitude ? longitude : null,
      ranking: str(data.Ranking) === '1',
      coefRanking: num(data.RankingKoef) || null,
      date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
      startTime: startTime && /^\d{1,2}:\d{2}(?::\d{2})?$/.test(startTime) ? startTime : null,
    },
    classes: (Array.isArray(data.Classes) ? [] : Object.values(data.Classes)).map(parseClass),
  };
}

export interface OrisEventSnapshot {
  event: OrisEventRecord;
  classes: OrisClassRecord[];
  competitors: OrisCompetitorRecord[];
}

/** Both reads must succeed; a failure propagates and nothing is planned. */
export async function fetchOrisEventSnapshot(
  orisEventId: string,
  fetchPayload: typeof fetchExternalPayload = fetchExternalPayload,
): Promise<OrisEventSnapshot> {
  if (!/^\d{1,12}$/.test(orisEventId)) {
    throw new ExternalImportError(`Invalid ORIS event id ${orisEventId}.`, 400);
  }
  const [eventPayload, entriesPayload] = await Promise.all([
    fetchPayload(buildOrisUrl('getEvent', { id: orisEventId }), {}, ORIS_TIMEOUT_MS),
    fetchPayload(buildOrisUrl('getEventEntries', { eventid: orisEventId }), {}, ORIS_TIMEOUT_MS),
  ]);
  const detail = parseOrisEvent(eventPayload);
  if (detail.event.externalId !== orisEventId) {
    throw new OrisResponseError('ORIS returned a different event than requested.');
  }
  return { ...detail, competitors: parseOrisEntries(entriesPayload) };
}
