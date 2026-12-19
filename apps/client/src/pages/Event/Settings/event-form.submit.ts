import type { EventDataSourceValue } from '@repo/shared';

import { localTimeToUtcTimeForStorage } from '@/lib/date';
import type { EventFormValues } from '../../../types';

export type ExternalEventProvider = 'ORIS' | 'EVENTOR';

/** Body of `POST /rest/v1/events` and `PUT /rest/v1/events/{id}`. */
export interface EventWritePayload {
  name: string;
  sportId: number | undefined;
  organizer: string;
  date: string;
  timezone: string;
  location: string;
  latitude: number | undefined;
  longitude: number | undefined;
  countryCode: string | undefined;
  zeroTime: string;
  discipline: string;
  defaultStartMode: string;
  currency: string | undefined;
  ranking: boolean;
  coefRanking: number | undefined;
  published: boolean;
  /** null clears the link, undefined leaves it unchanged. */
  externalSource: ExternalEventProvider | null | undefined;
  externalEventId: string | null | undefined;
  /** Create only (ADR 0022). */
  dataSource?: EventDataSourceValue;
}

/** The general information entered in step 1 of the creation wizard. */
export interface EventCreateDraft {
  values: EventFormValues;
  payload: EventWritePayload;
  imageFile: File | null;
}

/**
 * Builds the request body from the form values, or null when the start time
 * cannot be converted to UTC.
 */
export function buildEventPayload(
  value: EventFormValues,
  external: {
    externalSource: ExternalEventProvider | null | undefined;
    externalEventId: string | null | undefined;
  },
  fallbackTimezone: string
): EventWritePayload | null {
  const zeroTime = localTimeToUtcTimeForStorage(
    value.zeroTime,
    value.date,
    value.timezone || fallbackTimezone
  );
  if (!zeroTime) return null;
  return {
    name: value.eventName,
    sportId: value.sportId ? parseInt(value.sportId, 10) : undefined,
    organizer: value.organizer,
    date: value.date,
    timezone: value.timezone,
    location: value.location,
    latitude: value.latitude ? parseFloat(value.latitude) : undefined,
    longitude: value.longitude ? parseFloat(value.longitude) : undefined,
    countryCode: value.countryCode || undefined,
    zeroTime,
    discipline: value.discipline || 'OTHER',
    defaultStartMode: value.defaultStartMode || 'StartList',
    currency: value.currency || undefined,
    ranking: value.ranking,
    coefRanking: value.coefRanking ? parseFloat(value.coefRanking) : undefined,
    published: value.published,
    externalSource: external.externalSource,
    externalEventId: external.externalEventId,
  };
}

/** Whether the draft links an ORIS event, which data source ORIS requires. */
export function draftLinksOris(draft: EventCreateDraft | null): boolean {
  return Boolean(
    draft?.payload.externalSource === 'ORIS' && draft.payload.externalEventId
  );
}
