import { describe, expect, it } from 'vitest';

import { sourceCapabilities } from './capabilities.js';
import { EVENT_DATA_SOURCES } from './policy.js';

const pick = (key: keyof ReturnType<typeof sourceCapabilities>) =>
  Object.fromEntries(
    [...EVENT_DATA_SOURCES, null].map(source => [String(source), sourceCapabilities(source)[key]])
  );

describe('sourceCapabilities', () => {
  it('lets OFeed manage classes and courses only when OFeed owns the event', () => {
    expect(pick('manageClassesInOfeed')).toEqual({
      OFEED: true,
      ORIS: false,
      QUICKEVENT: false,
      MEOS: false,
      IOF_XML: false,
      null: false,
    });
    expect(pick('manageCoursesInOfeed')).toEqual(pick('manageClassesInOfeed'));
  });

  it('offers manual start and result list uploads only to other IOF XML software', () => {
    expect(pick('manualCompetitionUpload')).toEqual({
      OFEED: false,
      ORIS: false,
      QUICKEVENT: false,
      MEOS: false,
      IOF_XML: true,
      null: true,
    });
  });

  it('marks timing software sources as externally managed', () => {
    expect(pick('externallyManaged')).toEqual({
      OFEED: false,
      ORIS: false,
      QUICKEVENT: true,
      MEOS: true,
      IOF_XML: true,
      null: false,
    });
    expect(pick('ofeedTimingResults')).toEqual({
      OFEED: true,
      ORIS: true,
      QUICKEVENT: false,
      MEOS: false,
      IOF_XML: false,
      null: true,
    });
  });

  it('names how the data arrive', () => {
    expect(pick('connection')).toEqual({
      OFEED: null,
      ORIS: 'ORIS',
      QUICKEVENT: 'QUICKEVENT',
      MEOS: 'MEOS',
      IOF_XML: 'IOF_XML',
      null: null,
    });
  });

  it('keeps entries and course checks in OFeed for OFeed and ORIS events', () => {
    expect(pick('ownsEntries')).toEqual({
      OFEED: true,
      ORIS: false,
      QUICKEVENT: false,
      MEOS: false,
      IOF_XML: false,
      null: true,
    });
    expect(pick('ownsCourses')).toEqual({
      OFEED: true,
      ORIS: true,
      QUICKEVENT: false,
      MEOS: false,
      IOF_XML: false,
      null: true,
    });
    expect(pick('orisSync')).toEqual({
      OFEED: false,
      ORIS: true,
      QUICKEVENT: false,
      MEOS: false,
      IOF_XML: false,
      null: false,
    });
    expect(pick('publishLiveResults')).toEqual({
      OFEED: true,
      ORIS: true,
      QUICKEVENT: false,
      MEOS: false,
      IOF_XML: false,
      null: false,
    });
  });
});
