import {
  canPublishLiveResults,
  EXTERNAL_TIMING_SOURCES,
  isChannelAllowed,
  readoutWritesResults,
  type EventDataSource,
} from './policy.js';

/**
 * How competition data reach OFeed for a source; drives the connection
 * instructions and the setup steps. OFeed itself has no connection.
 */
export type SourceConnection = 'ORIS' | 'QUICKEVENT' | 'MEOS' | 'IOF_XML';

/**
 * What OFeed offers for an event with the given data source (ADR 0022). Every
 * field is derived from the policy functions the server enforces, so the
 * administration cannot offer an operation the API would refuse. Permissions
 * of the user are checked separately.
 */
export interface SourceCapabilities {
  source: EventDataSource | null;
  /** Classes are created and edited in OFeed (`class.service`). */
  manageClassesInOfeed: boolean;
  /** Courses and controls are edited in OFeed (course editor). */
  manageCoursesInOfeed: boolean;
  /** OFeed keeps the entries: entry window, payments, registration. */
  ownsEntries: boolean;
  /** OFeed checks that every class has a course (courses are not sent by timing software). */
  ownsCourses: boolean;
  /** A signed-in person may upload IOF XML start and result lists. */
  manualCompetitionUpload: boolean;
  /** The ORIS synchronization may write the event. */
  orisSync: boolean;
  /** OFeed card readout writes results. */
  ofeedTimingResults: boolean;
  /** OFeed may send results on to live result services (ADR 0030). */
  publishLiveResults: boolean;
  /** Another application owns classes, competitors and results. */
  externallyManaged: boolean;
  connection: SourceConnection | null;
}

const CONNECTION: Readonly<Record<EventDataSource, SourceConnection | null>> = {
  OFEED: null,
  ORIS: 'ORIS',
  QUICKEVENT: 'QUICKEVENT',
  MEOS: 'MEOS',
  IOF_XML: 'IOF_XML',
};

export function sourceCapabilities(source: EventDataSource | null): SourceCapabilities {
  const ownsEntries = source === null || source === 'OFEED';
  return {
    source,
    manageClassesInOfeed: source === 'OFEED',
    manageCoursesInOfeed: source === 'OFEED',
    ownsEntries,
    ownsCourses: ownsEntries || source === 'ORIS',
    manualCompetitionUpload: isChannelAllowed(source, 'IOF_XML_UPLOAD', 'USER'),
    orisSync: isChannelAllowed(source, 'ORIS_SYNC', 'USER'),
    ofeedTimingResults: readoutWritesResults(source),
    publishLiveResults: canPublishLiveResults(source),
    externallyManaged: source !== null && EXTERNAL_TIMING_SOURCES.has(source),
    connection: source === null ? null : CONNECTION[source],
  };
}
