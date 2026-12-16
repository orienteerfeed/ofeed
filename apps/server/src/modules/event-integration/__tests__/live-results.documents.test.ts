import { describe, expect, it } from 'vitest';

import type { IofExportSnapshot } from '../../iof-export/iof-export.service.js';
import {
  documentChunks,
  documentHash,
  hasResults,
  hasStartList,
  publicSnapshot,
} from '../live-results.documents.js';

const at = (time: string) => new Date(`2026-05-17T${time}Z`);

function snapshot(
  event: Record<string, unknown> = {},
  competitor: Record<string, unknown> = {},
): IofExportSnapshot {
  return {
    event: {
      id: 'e1',
      name: 'Test',
      date: at('08:00:00'),
      timezone: 'Europe/Prague',
      discipline: 'LONG',
      dataSource: 'OFEED',
      timingPrecision: 'SECONDS',
      splitPublicationMode: 'UNRESTRICTED',
      splitPublicationAt: null,
      organizerDetails: null,
      latitude: null,
      longitude: null,
      published: false,
      ...event,
    },
    classes: [
      {
        id: 1,
        eventId: 'e1',
        name: 'H21',
        courseVariants: [],
        course: null,
        length: null,
        climb: null,
        controlsCount: null,
        fee: null,
        status: 'NORMAL',
      },
    ],
    competitors: [
      {
        id: 10,
        classId: 1,
        firstname: 'Jan',
        lastname: 'Testovací',
        registration: 'TST0001',
        license: 'A',
        rankingPoints: 5000,
        status: 'OK',
        startTime: at('09:00:00'),
        finishTime: at('09:30:00'),
        time: 1800,
        teamId: null,
        leg: null,
        card: 123,
        organisation: null,
        lateStart: false,
        splits: [
          { controlCode: 31, time: 100 },
          { controlCode: 32, time: 200 },
        ],
        ...competitor,
      },
    ],
    teams: [],
    links: [],
    entryItems: [],
    controls: [
      { code: '31', radio: true },
      { code: '32', radio: false },
    ],
    courses: [],
    maps: [],
  } as unknown as IofExportSnapshot;
}

const codes = (value: IofExportSnapshot) =>
  value.competitors[0].splits.map((split) => split.controlCode);

describe('live results documents', () => {
  it('sends all splits only when OFeed publishes them', () => {
    const now = at('12:00:00');
    expect(codes(publicSnapshot(snapshot(), now))).toEqual([31, 32]);
    expect(codes(publicSnapshot(snapshot({ splitPublicationMode: 'DISABLED' }), now))).toEqual([
      31,
    ]);
    const scheduled = snapshot({
      splitPublicationMode: 'SCHEDULED',
      splitPublicationAt: at('13:00:00'),
    });
    expect(codes(publicSnapshot(scheduled, now))).toEqual([31]);
    expect(codes(publicSnapshot(scheduled, at('13:00:00')))).toEqual([31, 32]);
  });

  it('waits for the last start of the class', () => {
    const value = snapshot({ splitPublicationMode: 'LAST_START' });
    value.competitors.push({
      ...value.competitors[0],
      id: 11,
      startTime: at('11:00:00'),
      splits: [],
    });
    expect(codes(publicSnapshot(value, at('10:59:59')))).toEqual([31]);
    expect(codes(publicSnapshot(value, at('11:00:00')))).toEqual([31, 32]);
  });

  it('leaves out data the other service does not need', () => {
    const now = at('12:00:00');
    const xml = [...documentChunks('result-list', publicSnapshot(snapshot(), now), now)].join('');
    expect(xml).toContain('Testovací');
    expect(xml).not.toContain('5000');
    expect(xml).not.toContain('license');
  });

  it('changes the hash with the content, not with the time', () => {
    expect(documentHash('result-list', snapshot())).toBe(documentHash('result-list', snapshot()));
    expect(documentHash('result-list', snapshot())).not.toBe(
      documentHash('result-list', snapshot({}, { time: 1801 })),
    );
  });

  it('recognizes when there is something to send', () => {
    const entered = { status: 'Inactive', startTime: null, finishTime: null, splits: [] };
    expect(hasStartList(snapshot({}, entered))).toBe(false);
    expect(hasResults(snapshot({}, entered))).toBe(false);
    expect(hasStartList(snapshot({}, { ...entered, startTime: at('09:00:00') }))).toBe(true);
    expect(hasResults(snapshot({}, { ...entered, status: 'DidNotStart' }))).toBe(true);
    expect(hasResults(snapshot({}, { ...entered, splits: [{ controlCode: 31, time: 5 }] }))).toBe(
      true,
    );
  });
});
