import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { validateXML } from 'xmllint-wasm';

vi.mock('../../organizer/access.service.js', () => ({ requireEventPermission: vi.fn() }));
import { requireEventPermission } from '../../organizer/access.service.js';
import { AuthzError } from '../../../utils/authz.js';
import {
  exportIofDocument,
  iofExportFilename,
  OFEED_CREATOR,
  orderSplitsByCourse,
  toIofDiscipline,
  toIofEventForm,
  type IofExportDocument,
} from '../iof-export.service.js';

const XSD_PATH = fileURLToPath(
  new URL('../../../../../../docs/agent-context/IOF.xsd', import.meta.url),
);
let schema = '';
beforeAll(async () => {
  schema = await readFile(XSD_PATH, 'utf8');
});

const decimal = (value: string) => ({ toString: () => value });
const at = (time: string) => new Date(`2026-05-17T${time}Z`);

const course = {
  id: 7,
  externalId: 'A',
  importSource: 'iof-xml',
  name: 'A',
  courseFamily: null,
  length: 4200,
  climb: 120,
  controlsCount: 2,
  mapId: 3,
  courseControls: [
    {
      controlCode: 'S1',
      sequence: 1,
      type: 'START',
      mapText: null,
      mapTextX: null,
      mapTextY: null,
      mapTextUnit: null,
      legLength: null,
      score: null,
      randomOrder: false,
      specialInstruction: 'NONE',
      tapedRouteLength: null,
    },
    {
      controlCode: '31',
      sequence: 2,
      type: 'CONTROL',
      mapText: '1',
      mapTextX: 4,
      mapTextY: 5,
      mapTextUnit: 'MM',
      legLength: 300,
      score: null,
      randomOrder: false,
      specialInstruction: 'NONE',
      tapedRouteLength: null,
    },
    {
      controlCode: '32',
      sequence: 3,
      type: 'CONTROL',
      mapText: null,
      mapTextX: null,
      mapTextY: null,
      mapTextUnit: null,
      legLength: 250,
      score: null,
      randomOrder: false,
      specialInstruction: 'TAPED_ROUTE',
      tapedRouteLength: 40,
    },
    {
      controlCode: 'F1',
      sequence: 4,
      type: 'FINISH',
      mapText: null,
      mapTextX: null,
      mapTextY: null,
      mapTextUnit: null,
      legLength: 100,
      score: null,
      randomOrder: false,
      specialInstruction: 'NONE',
      tapedRouteLength: null,
    },
  ],
};

const club = {
  id: 11,
  externalId: '205',
  name: 'K.O.B. Choceň',
  shortName: 'CHC',
  nationality: 'CZE',
};

const competitor = (id: number, overrides: Record<string, unknown> = {}) => ({
  id,
  classId: 1,
  firstname: 'Jana',
  lastname: `Runner${id}`,
  bibNumber: id,
  nationality: 'CZE',
  registration: `chc850${id}`,
  license: 'A',
  rankingPoints: 1200,
  organisation: club,
  card: 2001000 + id,
  startTime: at(`08:0${id}:00`),
  finishTime: at(`08:3${id}:00`),
  time: 1800 + id,
  teamId: null,
  leg: null,
  status: 'OK',
  lateStart: false,
  externalId: null,
  splits: [
    { controlCode: 32, time: 600 },
    { controlCode: 31, time: 300 },
  ],
  ...overrides,
});

function fakeDb(eventOverrides: Record<string, unknown> = {}) {
  const event = {
    id: 'evt1',
    slug: 'chc 2026/sprint',
    name: 'CHC přebor 2026',
    organizer: 'K.O.B. Choceň',
    organizerDetails: {
      name: 'K.O.B. Choceň z.s.',
      street: 'Hlavní 1',
      city: 'Choceň',
      postalCode: '565 01',
      country: 'CZ',
      companyId: '123',
    },
    date: at('08:00:00'),
    timezone: 'Europe/Prague',
    location: 'Choceň',
    latitude: 49.99,
    longitude: 16.22,
    countryId: 'CZ',
    externalSource: 'ORIS',
    externalEventId: '9001',
    dataSource: 'ORIS',
    discipline: 'MIDDLE',
    eventFormat: 'Standard',
    defaultStartMode: 'StartList',
    timingPrecision: 'SECONDS',
    ranking: true,
    coefRanking: 1.05,
    resultsOfficialAt: null,
    published: true,
    currency: { iso4217Alpha3: 'CZK' },
    lateEntryFeePercent: decimal('50'),
    ...eventOverrides,
  };
  return {
    event: { findUnique: vi.fn(async () => event) },
    class: {
      findMany: vi.fn(async () => [
        {
          id: 1,
          externalId: null,
          name: 'D21',
          startName: 'Start 1',
          courseId: 7,
          course,
          length: null,
          climb: null,
          controlsCount: null,
          maxNumberOfCompetitors: 60,
          minAge: 21,
          maxAge: null,
          minTeamMembers: null,
          maxTeamMembers: null,
          sex: 'F',
          resultListMode: null,
          startMode: 'StartList',
          startWindowFrom: null,
          startWindowTo: null,
          fee: decimal('250.00'),
          lateEntryFeeDisabled: false,
          awardedPlaces: 3,
          status: 'NORMAL',
          courseVariants: [{ course }],
        },
      ]),
    },
    competitor: {
      findMany: vi.fn(async () => [
        competitor(1),
        competitor(2, { status: 'MissingPunch', registration: 'name-hash-x' }),
      ]),
    },
    team: { findMany: vi.fn(async () => []) },
    externalRecordLink: {
      findMany: vi.fn(async () => [
        { provider: 'ORIS', entityType: 'CLASS', externalId: '501', localId: '1' },
        { provider: 'ORIS', entityType: 'COMPETITOR', externalId: '7001', localId: '1' },
      ]),
    },
    entryItem: {
      findMany: vi.fn(async () => [{ id: 55, competitorId: 2, createdAt: at('06:00:00') }]),
    },
    control: {
      findMany: vi.fn(async () => [
        {
          code: '31',
          type: 'CONTROL',
          radio: true,
          name: null,
          latitude: 49.991,
          longitude: 16.221,
          altitude: 300,
          mapX: 10,
          mapY: 20,
          mapUnit: 'MM',
          description: null,
        },
        {
          code: 'S1',
          type: 'START',
          radio: false,
          name: null,
          latitude: null,
          longitude: null,
          altitude: null,
          mapX: null,
          mapY: null,
          mapUnit: 'MM',
          description: null,
        },
      ]),
    },
    course: { findMany: vi.fn(async () => [course]) },
    courseMap: {
      findMany: vi.fn(async () => [
        {
          id: 3,
          externalId: null,
          scale: 10000,
          mapTopLeftX: 0,
          mapTopLeftY: 297,
          mapBottomRightX: 210,
          mapBottomRightY: 0,
          mapPositionUnit: 'MM',
        },
      ]),
    },
  };
}

async function exportText(document: IofExportDocument, db = fakeDb()) {
  const file = await exportIofDocument(
    db as never,
    { userId: 1 } as never,
    'evt1',
    document,
    at('12:00:00'),
  );
  return { filename: file.filename, xml: [...file.chunks].join('') };
}

async function expectValid(xml: string) {
  const result = await validateXML({
    xml: [{ fileName: 'export.xml', contents: xml }],
    schema: [{ fileName: 'IOF.xsd', contents: schema }],
  });
  expect(result.errors.map((error) => error.rawMessage)).toEqual([]);
}

beforeEach(() => {
  vi.mocked(requireEventPermission).mockReset();
  vi.mocked(requireEventPermission).mockResolvedValue({} as never);
});

describe('IOF XML export service', () => {
  it.each([
    ['start-list', 'startlist.read'],
    ['result-list', 'results.read'],
    ['course-data', 'courses.read'],
    ['entry-list', 'entries.read'],
  ] as const)('exports a valid %s with the %s permission', async (document, permission) => {
    const { xml, filename } = await exportText(document);
    await expectValid(xml);
    expect(filename).toBe(`chc-2026-sprint-${document}.xml`);
    expect(xml).toContain(`creator="${OFEED_CREATOR}"`);
    expect(OFEED_CREATOR).toMatch(/^OFeed \d+\.\d+\.\d+/);
    expect(xml).toContain('<Id type="ORIS">9001</Id>');
    expect(requireEventPermission).toHaveBeenCalledWith(
      expect.anything(),
      { userId: 1 },
      'evt1',
      permission,
    );
  });

  it('does not load data when the permission is missing', async () => {
    const db = fakeDb();
    vi.mocked(requireEventPermission).mockImplementation(async () => {
      throw new AuthzError('Not authorized for this event', 403);
    });
    await expect(
      exportIofDocument(db as never, null, 'evt1', 'result-list'),
    ).rejects.toBeInstanceOf(AuthzError);
    expect(db.competitor.findMany).not.toHaveBeenCalled();
  });

  it('writes ids ORIS recognises and OFeed data in the extension namespace', async () => {
    const { xml } = await exportText('result-list');
    expect(xml).toContain('<Id type="CZE">CHC8501</Id>');
    expect(xml).not.toContain('name-hash-x');
    expect(xml).toContain('<EntryId type="ORIS">7001</EntryId>');
    expect(xml).toContain('<EntryId type="OFeed">55</EntryId>');
    expect(xml).toContain('<Id type="ORIS">501</Id>');
    expect(xml).toContain('<Amount currency="CZK">250</Amount>');
    expect(xml).toContain('<Fee type="Late">');
    expect(xml).toContain('<Amount currency="CZK">375</Amount>');
    expect(xml).toContain('<URL type="Website">http');
    expect(xml).toContain('<ofeed:Competitor id="1" license="A" rankingPoints="1200"/>');
    // Splits follow the course, not the stored order.
    expect(xml.indexOf('<ControlCode>31</ControlCode>')).toBeLessThan(
      xml.indexOf('<ControlCode>32</ControlCode>'),
    );
    expect(xml).toMatch(
      /<Time>1801<\/Time>\s*<TimeBehind>0<\/TimeBehind>\s*<Position>1<\/Position>/,
    );
  });

  it('writes control positions, map corners and course assignments', async () => {
    const { xml } = await exportText('course-data');
    expect(xml).toContain('<Position lng="16.221" lat="49.991" alt="300"/>');
    expect(xml).toContain('<MapPosition x="10" y="20" unit="mm"/>');
    expect(xml).toContain('<MapPositionTopLeft x="0" y="297" unit="mm"/>');
    expect(xml).toContain('<MapTextPosition x="4" y="5" unit="mm"/>');
    expect(xml).toContain('specialInstruction="TapedRoute"');
    expect(xml).toContain('<ClassName>D21</ClassName>');
    expect(xml).toContain('<ofeed:Control radio="true"/>');
  });

  it('leaves the URL out of unpublished events', async () => {
    const { xml } = await exportText(
      'start-list',
      fakeDb({ published: false, externalSource: null, slug: null }),
    );
    expect(xml).not.toContain('<URL');
    expect(xml).toContain('<Id type="OFeed">evt1</Id>');
  });
});

describe('IOF export helpers', () => {
  it('orders splits by the course and appends the rest by time', () => {
    const splits = [
      { controlCode: '33', time: 50 },
      { controlCode: '32', time: null },
      { controlCode: '31', time: 100 },
      { controlCode: '31', time: 400 },
    ];
    expect(
      orderSplitsByCourse(splits, ['31', '32', '31']).map((split) => [
        split.controlCode,
        split.time,
      ]),
    ).toEqual([
      ['31', 100],
      ['32', null],
      ['31', 400],
      ['33', 50],
    ]);
    expect(orderSplitsByCourse(splits, []).map((split) => split.time)).toEqual([
      50,
      100,
      400,
      null,
    ]);
  });

  it('maps disciplines and forms and builds safe file names', () => {
    expect(toIofDiscipline('KNOCKOUT_SPRINT')).toBe('Sprint');
    expect(toIofDiscipline('NIGHT')).toBe('Other');
    expect(toIofEventForm('SPRINT_RELAY')).toBe('Relay');
    expect(toIofEventForm('TEAMS')).toBe('Team');
    expect(toIofEventForm('LONG')).toBe('Individual');
    expect(iofExportFilename({ id: 'evt1', slug: null }, 'entry-list')).toBe('evt1-entry-list.xml');
    expect(iofExportFilename({ id: 'x', slug: '"/../' }, 'start-list')).toBe(
      'event-start-list.xml',
    );
  });
});
