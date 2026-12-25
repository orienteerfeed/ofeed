import { describe, expect, it } from 'vitest';

import {
  assertChannelAllowed,
  canPublishLiveResults,
  CHANNEL_ORIGINS,
  channelRefusal,
  checkExternalIdWrite,
  DATA_CHANNELS,
  DataSourceMismatchError,
  detectDataSources,
  EVENT_DATA_SOURCES,
  externalIdWriteMessage,
  isChannelAllowed,
  planDataSourceChange,
  suggestDataSource,
  type DataSourceEvidence,
  readoutWritesResults,
  startListBlock,
} from './policy.js';

const none: DataSourceEvidence = { orisLinks: 0, iofUploads: 0, iofCreators: [], meosUploads: 0 };

describe('isChannelAllowed', () => {
  it('lets only the source system write the event', () => {
    const allowed = Object.fromEntries(
      EVENT_DATA_SOURCES.map(source => [
        source,
        DATA_CHANNELS.filter(channel => isChannelAllowed(source, channel, 'INTEGRATION')),
      ])
    );
    expect(allowed).toEqual({
      OFEED: [],
      ORIS: ['ORIS_SYNC'],
      QUICKEVENT: ['IOF_XML_UPLOAD'],
      MEOS: ['MEOS_MOP'],
      IOF_XML: ['IOF_XML_UPLOAD'],
    });
  });

  it('accepts manual uploads only where the source allows a person to send its data', () => {
    const allowed = Object.fromEntries(
      [...EVENT_DATA_SOURCES, null].map(source => [
        String(source),
        DATA_CHANNELS.filter(channel => isChannelAllowed(source, channel, 'USER')),
      ])
    );
    expect(allowed).toEqual({
      OFEED: [],
      ORIS: ['ORIS_SYNC'],
      QUICKEVENT: [],
      MEOS: [],
      IOF_XML: ['IOF_XML_UPLOAD'],
      null: ['IOF_XML_UPLOAD', 'MEOS_MOP'],
    });
  });

  it('keeps the pre-existing channels open for events without a configured source', () => {
    for (const origin of CHANNEL_ORIGINS) {
      expect(isChannelAllowed(null, 'IOF_XML_UPLOAD', origin)).toBe(true);
      expect(isChannelAllowed(null, 'MEOS_MOP', origin)).toBe(true);
    }
    expect(() => assertChannelAllowed(null, 'MEOS_MOP', 'INTEGRATION')).not.toThrow();
  });

  it('opens the ORIS synchronization only for source ORIS', () => {
    expect(isChannelAllowed(null, 'ORIS_SYNC', 'USER')).toBe(false);
    expect(() => assertChannelAllowed(null, 'ORIS_SYNC', 'USER')).toThrow(
      /no data source; ORIS synchronization needs it chosen explicitly/
    );
  });

  it('explains the refusal to API clients', () => {
    expect(() => assertChannelAllowed('QUICKEVENT', 'ORIS_SYNC', 'USER')).toThrow(
      DataSourceMismatchError
    );
    expect(() => assertChannelAllowed('ORIS', 'IOF_XML_UPLOAD', 'USER')).toThrow(
      expect.objectContaining({
        code: 'DATA_SOURCE_MISMATCH',
        source: 'ORIS',
        channel: 'IOF_XML_UPLOAD',
        message: expect.stringMatching(/from ORIS; IOF XML start and result lists/),
      })
    );
  });

  it('refuses a manual upload to a QuickEvent event with its own code', () => {
    expect(channelRefusal('QUICKEVENT', 'IOF_XML_UPLOAD', 'USER')).toBe(
      'DATA_SOURCE_INTEGRATION_ONLY'
    );
    expect(() => assertChannelAllowed('QUICKEVENT', 'IOF_XML_UPLOAD', 'USER')).toThrow(
      expect.objectContaining({
        code: 'DATA_SOURCE_INTEGRATION_ONLY',
        message: expect.stringMatching(
          /managed in QuickEvent.*only through the QuickEvent connection/
        ),
      })
    );
    // A foreign channel stays a mismatch, whoever sends it.
    expect(channelRefusal('QUICKEVENT', 'MEOS_MOP', 'USER')).toBe('DATA_SOURCE_MISMATCH');
  });
});

describe('detectDataSources and suggestDataSource', () => {
  it('reports nothing for an empty event', () => {
    expect(detectDataSources(none)).toEqual([]);
    expect(suggestDataSource(none)).toBeNull();
  });

  it('tells QuickEvent uploads from other IOF XML software', () => {
    const quickEvent = { ...none, iofUploads: 2, iofCreators: ['QuickEvent 3.4.7'] };
    expect(detectDataSources(quickEvent)).toEqual(['QUICKEVENT']);
    expect(suggestDataSource(quickEvent)).toBe('QUICKEVENT');
    const other = { ...none, iofUploads: 1, iofCreators: ['SportSoftware OE12'] };
    expect(detectDataSources(other)).toEqual(['IOF_XML']);
    expect(detectDataSources({ ...none, iofUploads: 1 })).toEqual(['IOF_XML']);
  });

  it('suggests nothing when the event already mixes systems', () => {
    const mixed = { ...none, orisLinks: 10, meosUploads: 1 };
    expect(detectDataSources(mixed)).toEqual(['ORIS', 'MEOS']);
    expect(suggestDataSource(mixed)).toBeNull();
    // Both IOF XML flavours share one channel: still a clear suggestion.
    const iof = { ...none, iofUploads: 2, iofCreators: ['QuickEvent', 'OE12'] };
    expect(suggestDataSource(iof)).toBe('QUICKEVENT');
  });
});

describe('planDataSourceChange', () => {
  it('allows any source on an event without imported data', () => {
    for (const source of [...EVENT_DATA_SOURCES, null]) {
      expect(planDataSourceChange(source, none)).toEqual({ allowed: true });
    }
  });

  it('refuses a source that could not keep the existing data in sync', () => {
    const orisData = { ...none, orisLinks: 40 };
    expect(planDataSourceChange('ORIS', orisData)).toEqual({ allowed: true });
    expect(planDataSourceChange('QUICKEVENT', orisData)).toEqual({
      allowed: false,
      reason: 'FOREIGN_DATA',
      sources: ['ORIS'],
    });
    expect(planDataSourceChange('OFEED', orisData)).toMatchObject({ allowed: false });
  });

  it('allows switching between sources of the same channel', () => {
    const quickEvent = { ...none, iofUploads: 1, iofCreators: ['QuickEvent'] };
    expect(planDataSourceChange('IOF_XML', quickEvent)).toEqual({ allowed: true });
  });

  it('refuses removing the source once imported data exist', () => {
    expect(planDataSourceChange(null, { ...none, meosUploads: 1 })).toEqual({
      allowed: false,
      reason: 'FOREIGN_DATA',
      sources: ['MEOS'],
    });
  });
});

describe('checkExternalIdWrite', () => {
  const write = (overrides: Partial<Parameters<typeof checkExternalIdWrite>[0]>) =>
    checkExternalIdWrite({
      source: 'QUICKEVENT',
      next: '27',
      current: null,
      takenByOther: false,
      ...overrides,
    });

  it('accepts a new id of a source that has external ids', () => {
    expect(write({})).toBeNull();
    expect(write({ source: 'MEOS' })).toBeNull();
    expect(write({ source: 'IOF_XML' })).toBeNull();
  });

  it('refuses an id another competitor of the event already has', () => {
    expect(write({ takenByOther: true })).toBe('EXTERNAL_ID_TAKEN');
  });

  it('refuses ids for sources without external ids', () => {
    expect(write({ source: 'OFEED' })).toBe('EXTERNAL_ID_NOT_ALLOWED');
    expect(write({ source: 'ORIS' })).toBe('EXTERNAL_ID_NOT_ALLOWED');
  });

  it('always allows clearing or keeping the value', () => {
    expect(write({ source: 'ORIS', next: '  ' })).toBeNull();
    expect(write({ source: 'ORIS', next: null })).toBeNull();
    expect(write({ source: 'OFEED', next: ' 27 ', current: '27', takenByOther: true })).toBeNull();
  });

  it('keeps unconfigured events permissive', () => {
    expect(write({ source: null, takenByOther: true })).toBeNull();
  });

  it('explains the refusal', () => {
    expect(externalIdWriteMessage('EXTERNAL_ID_TAKEN', 'QUICKEVENT', '27')).toMatch(
      /externalId 27 already belongs to another competitor/
    );
    expect(externalIdWriteMessage('EXTERNAL_ID_NOT_ALLOWED', 'ORIS', '27')).toMatch(
      /ORIS synchronization keeps ORIS ids/
    );
  });
});

describe('readoutWritesResults', () => {
  it('lets OFeed readouts write results unless timing software owns them', () => {
    expect(readoutWritesResults(null)).toBe(true);
    expect(readoutWritesResults('OFEED')).toBe(true);
    expect(readoutWritesResults('ORIS')).toBe(true);
    expect(readoutWritesResults('QUICKEVENT')).toBe(false);
    expect(readoutWritesResults('MEOS')).toBe(false);
    expect(readoutWritesResults('IOF_XML')).toBe(false);
  });
});

describe('canPublishLiveResults', () => {
  it('publishes only results computed by OFeed', () => {
    expect(EVENT_DATA_SOURCES.filter(canPublishLiveResults)).toEqual(['OFEED', 'ORIS']);
    expect(canPublishLiveResults(null)).toBe(false);
  });
});

describe('startListBlock', () => {
  const none = { publishedByOfeed: false, hasStartTimes: false, startListUploaded: false };

  it('lets OFeed draw while nobody else made the start list', () => {
    expect(startListBlock({ ...none, source: 'OFEED' })).toBeNull();
    expect(startListBlock({ ...none, source: 'ORIS' })).toBeNull();
    expect(startListBlock({ ...none, source: null })).toBe('NO_DATA_SOURCE');
  });

  it.each(['QUICKEVENT', 'MEOS', 'IOF_XML'] as const)('never draws for %s', source => {
    expect(startListBlock({ ...none, source })).toBe('EXTERNAL_SOURCE');
    expect(startListBlock({ ...none, source, publishedByOfeed: true })).toBe('EXTERNAL_SOURCE');
  });

  it.each(['OFEED', 'ORIS', null] as const)('keeps start times of another app (%s)', source => {
    expect(startListBlock({ ...none, source, hasStartTimes: true })).toBe('EXTERNAL_START_LIST');
    expect(startListBlock({ ...none, source, startListUploaded: true })).toBe(
      'EXTERNAL_START_LIST'
    );
  });

  it('redraws a start list OFeed published itself', () => {
    expect(
      startListBlock({ ...none, source: 'OFEED', publishedByOfeed: true, hasStartTimes: true })
    ).toBeNull();
  });
});
