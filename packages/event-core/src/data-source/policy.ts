/**
 * Event data source (ADR 0022): one system of record per event owns its
 * classes, competitors and results. Only that system's channel may write
 * them, so data from another system cannot create duplicates or overwrite
 * records it does not know.
 */

/** Systems an event can take its data from. */
export const EVENT_DATA_SOURCES = ['OFEED', 'ORIS', 'QUICKEVENT', 'MEOS', 'IOF_XML'] as const;
export type EventDataSource = (typeof EVENT_DATA_SOURCES)[number];

/** Import channels that write classes, competitors or results. */
export const DATA_CHANNELS = ['ORIS_SYNC', 'IOF_XML_UPLOAD', 'MEOS_MOP'] as const;
export type DataChannel = (typeof DATA_CHANNELS)[number];

/**
 * The channel each source writes through. OFeed has none: its data are
 * entered in OFeed (registration, race office) and every import is refused.
 * QuickEvent and other timing software share the IOF XML 3 upload.
 */
export const SOURCE_CHANNEL: Readonly<Record<EventDataSource, DataChannel | null>> = {
  OFEED: null,
  ORIS: 'ORIS_SYNC',
  QUICKEVENT: 'IOF_XML_UPLOAD',
  MEOS: 'MEOS_MOP',
  IOF_XML: 'IOF_XML_UPLOAD',
};

/**
 * Channels added together with data sources. They write only when the event
 * chose their source explicitly; an unconfigured event does not offer them.
 */
export const OPT_IN_CHANNELS: ReadonlySet<DataChannel> = new Set<DataChannel>(['ORIS_SYNC']);

/**
 * Who sends the data through a channel, taken from how the request was
 * authenticated, never from what it claims: `INTEGRATION` is the event
 * credential the timing software uses (event password, MeOS binding),
 * `USER` is a signed-in person (web upload, ORIS synchronization).
 */
export const CHANNEL_ORIGINS = ['INTEGRATION', 'USER'] as const;
export type ChannelOrigin = (typeof CHANNEL_ORIGINS)[number];

/**
 * Sources whose data arrive only from their software. A person cannot upload
 * the same documents by hand, although the format is the same: QuickEvent
 * events would otherwise get start and result lists that QuickEvent does not
 * know (ADR 0022, amendment 2026-12-19).
 */
export const INTEGRATION_ONLY_SOURCES: ReadonlySet<EventDataSource> = new Set<EventDataSource>([
  'QUICKEVENT',
  'MEOS',
]);

export type ChannelRefusal = 'DATA_SOURCE_MISMATCH' | 'DATA_SOURCE_INTEGRATION_ONLY';

/**
 * Why the channel may not write the event's data, or null when it may. An
 * event without a configured source (`null`) accepts the channels that
 * existed before ADR 0022 (IOF XML, MeOS) from any origin, but not the opt-in
 * ORIS synchronization.
 */
export function channelRefusal(
  source: EventDataSource | null,
  channel: DataChannel,
  origin: ChannelOrigin
): ChannelRefusal | null {
  if (source === null) return OPT_IN_CHANNELS.has(channel) ? 'DATA_SOURCE_MISMATCH' : null;
  if (SOURCE_CHANNEL[source] !== channel) return 'DATA_SOURCE_MISMATCH';
  if (origin === 'USER' && INTEGRATION_ONLY_SOURCES.has(source)) {
    return 'DATA_SOURCE_INTEGRATION_ONLY';
  }
  return null;
}

/** Whether the channel may write the event's data (see `channelRefusal`). */
export function isChannelAllowed(
  source: EventDataSource | null,
  channel: DataChannel,
  origin: ChannelOrigin
): boolean {
  return channelRefusal(source, channel, origin) === null;
}

/**
 * Sources whose results come from external timing software. OFeed's own card
 * readout then keeps the evidence but never writes results, so the two
 * systems cannot overwrite each other.
 */
export const EXTERNAL_TIMING_SOURCES: ReadonlySet<EventDataSource> = new Set<EventDataSource>([
  'QUICKEVENT',
  'MEOS',
  'IOF_XML',
]);

/** Whether an OFeed card readout may write the competitor's result. */
export function readoutWritesResults(source: EventDataSource | null): boolean {
  return source === null || !EXTERNAL_TIMING_SOURCES.has(source);
}

/**
 * Sources whose results OFeed computes itself, so it may send them on to a
 * live results service (ADR 0030). Timing software uploads its own results;
 * an unconfigured event could send the same results twice.
 */
export function canPublishLiveResults(source: EventDataSource | null): boolean {
  return source === 'OFEED' || source === 'ORIS';
}

export const START_LIST_BLOCKS = [
  'EXTERNAL_SOURCE',
  'EXTERNAL_START_LIST',
  'NO_DATA_SOURCE',
] as const;
/**
 * Why OFeed must not draw the start list. `EXTERNAL_SOURCE`: timing software
 * owns the event. `EXTERNAL_START_LIST`: the start times come from another
 * application. `NO_DATA_SOURCE`: the event has to choose its source first.
 */
export type StartListBlock = (typeof START_LIST_BLOCKS)[number];

export interface StartListEvidence {
  source: EventDataSource | null;
  /** OFeed published a start list; the start times are its own. */
  publishedByOfeed: boolean;
  /** A competitor of a class with individual starts has a start time. */
  hasStartTimes: boolean;
  /** An IOF XML StartList was uploaded. */
  startListUploaded: boolean;
}

/**
 * Publishing overwrites the start time of every drawn competitor (ADR 0025),
 * so OFeed draws only while no other application made the start list, and only
 * for an event that chose OFeed or ORIS: an unconfigured event still accepts
 * start lists from timing software.
 */
export function startListBlock(evidence: StartListEvidence): StartListBlock | null {
  const { source } = evidence;
  if (source !== null && EXTERNAL_TIMING_SOURCES.has(source)) return 'EXTERNAL_SOURCE';
  if (!evidence.publishedByOfeed && (evidence.hasStartTimes || evidence.startListUploaded)) {
    return 'EXTERNAL_START_LIST';
  }
  return source === null ? 'NO_DATA_SOURCE' : null;
}

export class DataSourceMismatchError extends Error {
  constructor(
    readonly source: EventDataSource | null,
    readonly channel: DataChannel,
    readonly code: ChannelRefusal = 'DATA_SOURCE_MISMATCH'
  ) {
    super(
      code === 'DATA_SOURCE_INTEGRATION_ONLY' && source !== null
        ? integrationOnlyMessage(source)
        : dataSourceMismatchMessage(source, channel)
    );
    this.name = 'DataSourceMismatchError';
  }
}

const SOURCE_LABEL: Readonly<Record<EventDataSource, string>> = {
  OFEED: 'OFeed',
  ORIS: 'ORIS',
  QUICKEVENT: 'QuickEvent',
  MEOS: 'MeOS',
  IOF_XML: 'IOF XML 3 software',
};

const CHANNEL_LABEL: Readonly<Record<DataChannel, string>> = {
  ORIS_SYNC: 'ORIS synchronization',
  IOF_XML_UPLOAD: 'IOF XML start and result lists',
  MEOS_MOP: 'MeOS data',
};

/** English message for API clients (QuickEvent and MeOS show it as is). */
export function dataSourceMismatchMessage(
  source: EventDataSource | null,
  channel: DataChannel
): string {
  if (source === null) {
    return (
      `The event has no data source; ${CHANNEL_LABEL[channel]} needs it chosen explicitly. ` +
      'Set the event data source in the event settings.'
    );
  }
  return (
    `The event takes its entries and results from ${SOURCE_LABEL[source]}; ` +
    `${CHANNEL_LABEL[channel]} are not accepted. Change the event data source in the event ` +
    'settings if this system should own the data.'
  );
}

/** English message for a manual upload to an integration-only source. */
export function integrationOnlyMessage(source: EventDataSource): string {
  return (
    `The event is managed in ${SOURCE_LABEL[source]}; its start lists and results arrive ` +
    `only through the ${SOURCE_LABEL[source]} connection. Make changes in ` +
    `${SOURCE_LABEL[source]} and let it send them to OFeed.`
  );
}

/** Throws DataSourceMismatchError when the channel may not write the event. */
export function assertChannelAllowed(
  source: EventDataSource | null,
  channel: DataChannel,
  origin: ChannelOrigin
): void {
  const refusal = channelRefusal(source, channel, origin);
  if (refusal !== null) {
    throw new DataSourceMismatchError(source, channel, refusal);
  }
}

/** What the event already holds from each import channel. */
export interface DataSourceEvidence {
  /** Classes or competitors linked to ORIS records by the ORIS synchronization. */
  orisLinks: number;
  /** Stored IOF XML start or result list uploads. */
  iofUploads: number;
  /** `creator` attributes of those uploads. */
  iofCreators: readonly string[];
  /** Stored MeOS (MOP) uploads. */
  meosUploads: number;
}

const QUICKEVENT_CREATOR = /quickevent/i;

/** Systems whose data the event already holds, in a stable order. */
export function detectDataSources(evidence: DataSourceEvidence): EventDataSource[] {
  const found: EventDataSource[] = [];
  if (evidence.orisLinks > 0) found.push('ORIS');
  if (evidence.iofUploads > 0) {
    const creators = evidence.iofCreators.filter(creator => creator.trim() !== '');
    const quickEvent = creators.some(creator => QUICKEVENT_CREATOR.test(creator));
    const other = creators.some(creator => !QUICKEVENT_CREATOR.test(creator));
    if (quickEvent) found.push('QUICKEVENT');
    if (other || creators.length === 0) found.push('IOF_XML');
  }
  if (evidence.meosUploads > 0) found.push('MEOS');
  return found;
}

/** The source to recommend: the only system the event holds data from. */
export function suggestDataSource(evidence: DataSourceEvidence): EventDataSource | null {
  const channels = new Set(detectDataSources(evidence).map(source => SOURCE_CHANNEL[source]));
  if (channels.size !== 1) return null;
  const [found] = detectDataSources(evidence);
  return found ?? null;
}

export type DataSourceChange =
  | { allowed: true }
  | {
      allowed: false;
      /** FOREIGN_DATA: the event holds data the new source cannot keep in sync. */
      reason: 'FOREIGN_DATA';
      sources: EventDataSource[];
    };

/**
 * Whether the event may switch to `next`. Refused when the event already
 * holds data from a channel the new source does not write through, because
 * those records could neither be updated nor matched without duplicates.
 * Removing the source (`null`) reopens every channel, so it is allowed only
 * while the event holds no imported data.
 */
export function planDataSourceChange(
  next: EventDataSource | null,
  evidence: DataSourceEvidence
): DataSourceChange {
  const found = detectDataSources(evidence);
  const foreign = found.filter(
    source => next === null || SOURCE_CHANNEL[source] !== SOURCE_CHANNEL[next]
  );
  if (foreign.length === 0) return { allowed: true };
  return { allowed: false, reason: 'FOREIGN_DATA', sources: foreign };
}

/**
 * Sources whose own ids live in `externalId` of classes and competitors.
 * OFeed has no external ids and ORIS identities live in identity links
 * (ADR 0021), so neither accepts a written `externalId`.
 */
export const SOURCES_WITH_EXTERNAL_IDS: ReadonlySet<EventDataSource> = new Set<EventDataSource>([
  'QUICKEVENT',
  'MEOS',
  'IOF_XML',
]);

export type ExternalIdWriteRefusal = 'EXTERNAL_ID_NOT_ALLOWED' | 'EXTERNAL_ID_TAKEN';

export interface ExternalIdWrite {
  source: EventDataSource | null;
  /** The value being written; blank means clearing it. */
  next: string | null | undefined;
  /** The record's current value; null for a new record. */
  current: string | null;
  /** Whether another record of the event already has `next`. */
  takenByOther: boolean;
}

export function normalizeExternalId(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * Checks a manual (API) write of `externalId`. Imports set it themselves.
 * Clearing and keeping the value are always allowed; an unconfigured event
 * keeps the permissive behavior from before ADR 0022.
 */
export function checkExternalIdWrite(write: ExternalIdWrite): ExternalIdWriteRefusal | null {
  const next = normalizeExternalId(write.next);
  if (next === null || next === normalizeExternalId(write.current)) return null;
  if (write.source === null) return null;
  if (!SOURCES_WITH_EXTERNAL_IDS.has(write.source)) return 'EXTERNAL_ID_NOT_ALLOWED';
  return write.takenByOther ? 'EXTERNAL_ID_TAKEN' : null;
}

/** English message for API clients. */
export function externalIdWriteMessage(
  refusal: ExternalIdWriteRefusal,
  source: EventDataSource,
  value: string
): string {
  if (refusal === 'EXTERNAL_ID_TAKEN') {
    return (
      `externalId ${value} already belongs to another competitor of this event; ` +
      `ids from ${SOURCE_LABEL[source]} must be unique.`
    );
  }
  return source === 'ORIS'
    ? 'The event takes its data from ORIS; the ORIS synchronization keeps ORIS ids, ' +
        'so externalId cannot be set.'
    : `The event takes its data from ${SOURCE_LABEL[source]}, which has no external ids, ` +
        'so externalId cannot be set.';
}
