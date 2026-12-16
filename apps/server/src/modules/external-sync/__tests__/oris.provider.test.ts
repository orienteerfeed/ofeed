import { describe, expect, it, vi } from 'vitest';

import {
  fetchOrisEventSnapshot,
  OrisResponseError,
  parseOrisEntries,
  parseOrisEvent,
} from '../oris.provider.js';

// Synthetic data shaped like an observed ORIS getEventEntries response.
const entry = (id: string, overrides: Record<string, unknown> = {}) => ({
  ID: id,
  ClassID: '501',
  ClassDesc: 'D21',
  RegNo: 'ABC1234',
  Name: 'Testová Jana',
  FirstName: 'Jana',
  LastName: 'Testová',
  RentSI: '0',
  SI: '8001234',
  Licence: 'B',
  RequestedStart: '',
  UserID: '1',
  ClubUserID: '1',
  ClubID: '1',
  Note: '',
  Nationality: 'CZ',
  Fee: '250',
  EntryStop: '1',
  ...overrides,
});

describe('parseOrisEntries', () => {
  it('maps entries to sync records', () => {
    const records = parseOrisEntries({
      Method: 'getEventEntries',
      Format: 'json',
      Status: 'OK',
      Data: {
        Entry_1: entry('1'),
        Entry_2: entry('2', {
          SI: '',
          Licence: null,
          RegNo: 'XYZ98765432',
          ClubID: '0',
          Nationality: 'XX',
        }),
      },
    });
    expect(records).toEqual([
      {
        externalId: '1',
        clubExternalId: '1',
        fields: {
          firstname: 'Jana',
          lastname: 'Testová',
          registration: 'ABC1234',
          card: 8_001_234,
          classExternalId: '501',
          license: 'B',
          nationality: 'CZE',
        },
      },
      {
        externalId: '2',
        clubExternalId: null,
        fields: expect.objectContaining({
          card: null,
          license: null,
          registration: 'XYZ9876543',
          nationality: null,
        }),
      },
    ]);
  });

  it('accepts an empty list and rejects anything invalid as a whole', () => {
    expect(parseOrisEntries({ Status: 'OK', Data: [] })).toEqual([]);
    expect(() =>
      parseOrisEntries({ Status: 'OK', Data: { Entry_1: entry('1'), Entry_2: entry('') } }),
    ).toThrow(OrisResponseError);
    expect(() => parseOrisEntries({ Status: 'ERROR', Data: [] })).toThrow(OrisResponseError);
    expect(() => parseOrisEntries('<html>maintenance</html>')).toThrow(OrisResponseError);
  });
});

// Synthetic data shaped like an observed ORIS getEvent response.
const orisEvent = (overrides: Record<string, unknown> = {}) => ({
  Status: 'OK',
  Data: {
    ID: '2077',
    Name: 'Oblastní mistrovství',
    Date: '2026-05-17',
    StartTime: '10:00',
    Place: 'Brno',
    GPSLat: '49.78',
    GPSLon: '18.26',
    Ranking: '1',
    RankingKoef: '1.02',
    Org1: { ID: '1', Abbr: 'ABC', Name: 'Klub ABC' },
    Org2: [],
    Classes: {
      Class_501: {
        ID: '501',
        Name: ' D21 ',
        Distance: '4.50',
        Climbing: '120',
        Controls: '14',
        Fee: '250',
        ClassDefinition: { ID: '1', AgeFrom: '21', AgeTo: '99', Gender: 'F', Name: 'D21' },
      },
      Class_502: {
        ID: '502',
        Name: 'HDR',
        Distance: '0.00',
        Climbing: '0',
        Controls: '0',
        Fee: '0',
        ClassDefinition: [],
      },
    },
    ...overrides,
  },
});

describe('parseOrisEvent', () => {
  it('reads event details and class parameters', () => {
    expect(parseOrisEvent(orisEvent())).toEqual({
      event: {
        externalId: '2077',
        name: 'Oblastní mistrovství',
        organizer: 'Klub ABC',
        location: 'Brno',
        latitude: 49.78,
        longitude: 18.26,
        ranking: true,
        coefRanking: 1.02,
        date: '2026-05-17',
        startTime: '10:00',
      },
      classes: [
        {
          externalId: '501',
          fields: {
            name: 'D21',
            length: 4500,
            climb: 120,
            controlsCount: 14,
            fee: 250,
            minAge: 21,
            maxAge: null,
            sex: 'F',
          },
        },
        {
          externalId: '502',
          fields: {
            name: 'HDR',
            length: null,
            climb: null,
            controlsCount: null,
            fee: 0,
            minAge: null,
            maxAge: null,
            sex: 'B',
          },
        },
      ],
    });
  });

  it('treats ORIS placeholders as empty and rejects invalid classes', () => {
    const empty = parseOrisEvent(
      orisEvent({ GPSLat: '0', GPSLon: '0', Org1: [], Date: '', StartTime: '', Classes: [] }),
    );
    expect(empty.event).toMatchObject({
      latitude: null,
      longitude: null,
      organizer: null,
      date: null,
      startTime: null,
    });
    expect(empty.classes).toEqual([]);
    expect(() =>
      parseOrisEvent(orisEvent({ Classes: { Class_1: { ID: '1', Name: '  ' } } })),
    ).toThrow(OrisResponseError);
  });
});

describe('fetchOrisEventSnapshot', () => {
  it('reads getEvent and getEventEntries and refuses invalid ids', async () => {
    const fetchPayload = vi.fn(async (url: string) =>
      url.includes('getEventEntries')
        ? { Status: 'OK', Data: { Entry_1: entry('1') } }
        : orisEvent(),
    );
    const snapshot = await fetchOrisEventSnapshot('2077', fetchPayload as never);
    expect(snapshot.classes).toHaveLength(2);
    expect(snapshot.event.name).toBe('Oblastní mistrovství');
    expect(snapshot.competitors).toHaveLength(1);
    expect(fetchPayload.mock.calls.map(([url]) => new URL(url).searchParams.get('method'))).toEqual(
      ['getEvent', 'getEventEntries'],
    );
    await expect(fetchOrisEventSnapshot('20; DROP', fetchPayload as never)).rejects.toMatchObject({
      statusCode: 400,
    });
  });
});
