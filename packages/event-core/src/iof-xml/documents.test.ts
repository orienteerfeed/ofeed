import { describe, expect, inject, it } from 'vitest';
import { validateXML } from 'xmllint-wasm';

import {
  buildIofCourseData,
  buildIofEntryList,
  buildIofResultList,
  buildIofStartList,
  rankIofClass,
} from './documents.js';
import type {
  IofCourseDataInput,
  IofExportClass,
  IofExportCompetitor,
  IofExportHeader,
  IofExportTeam,
} from './model.js';
import { serializeXmlDocument, type XmlElement } from './writer.js';

declare module 'vitest' {
  export interface ProvidedContext {
    /** docs/agent-context/IOF.xsd, read by vitest.config.ts. */
    iofXsd: string;
  }
}

const schema = inject('iofXsd');

const render = (root: XmlElement) => [...serializeXmlDocument(root)].join('');

async function expectValid(xml: string) {
  const result = await validateXML({
    xml: [{ fileName: 'export.xml', contents: xml }],
    schema: [{ fileName: 'IOF.xsd', contents: schema }],
  });
  expect(result.errors.map(error => error.rawMessage)).toEqual([]);
  expect(result.valid).toBe(true);
}

const at = (time: string) => new Date(`2026-05-17T${time}Z`);

const header: IofExportHeader = {
  creator: 'OFeed 1.10.0',
  createTime: at('12:00:00'),
  timeZone: 'Europe/Prague',
  timeFractionDigits: 1,
  event: {
    id: { value: '9001', type: 'ORIS' },
    name: 'Oblastní žebříček & "Sprint" <A>',
    start: at('08:00:00'),
    form: 'Individual',
    organiser: {
      name: 'K.O.B. Choceň',
      country: 'CZE',
      address: { street: 'Hlavní 1', zipCode: '565 01', city: 'Choceň', country: 'CZE' },
    },
    race: {
      name: 'Oblastní žebříček',
      position: { lat: 49.9968, lng: 16.2232 },
      discipline: 'Middle',
    },
    urls: [{ url: 'https://ofeed.live/events/evt1', type: 'Website' }],
    extension: { id: 'evt1', dataSource: 'ORIS', timingPrecision: 'TENTHS', ranking: true },
  },
};

const classes: IofExportClass[] = [
  {
    key: '1',
    id: { value: '501', type: 'ORIS' },
    name: 'D21',
    sex: 'F',
    minAge: 21,
    maxNumberOfCompetitors: 60,
    resultListMode: 'Default',
    status: 'Normal',
    fees: [{ name: 'Entry fee', amount: 250, currency: 'CZK' }],
    courses: [{ name: 'A', length: 4200, climb: 120, numberOfControls: 14 }],
    startName: 'Start 1',
    startMode: 'StartList',
    startWindow: { from: at('08:00:00'), to: at('10:00:00') },
    extension: { id: '1', awardedPlaces: 3, status: 'NORMAL' },
  },
  { key: '2', name: 'H10N', resultListMode: 'Unordered' },
  { key: '3', name: 'Štafety', minTeamMembers: 3, maxTeamMembers: 3 },
];

const competitor = (
  key: string,
  overrides: Partial<IofExportCompetitor> = {}
): IofExportCompetitor => ({
  key,
  classKey: '1',
  entryId: { value: `E${key}`, type: 'ORIS' },
  person: {
    ids: [
      { value: `CHC850${key}`, type: 'CZE' },
      { value: key, type: 'OFeed' },
    ],
    family: `Runner${key}`,
    given: 'Jana',
    nationality: 'CZE',
  },
  organisation: {
    id: { value: '205', type: 'ORIS' },
    name: 'K.O.B. Choceň',
    shortName: 'CHC',
    country: 'CZE',
  },
  bibNumber: Number(key),
  startTime: at(`08:0${key}:00`),
  finishTime: at(`08:3${key}:15.4`),
  timeSeconds: 1815,
  status: 'OK',
  card: 2001000 + Number(key),
  splits: [
    { controlCode: '31', timeSeconds: 120 },
    { controlCode: '32', timeSeconds: null },
  ],
  extension: { id: key, license: 'A', lateStart: false },
  ...overrides,
});

const competitors: IofExportCompetitor[] = [
  competitor('1'),
  competitor('2', { timeSeconds: 1700 }),
  competitor('3', { timeSeconds: 1700 }),
  competitor('4', { status: 'MissingPunch', timeSeconds: 1600 }),
  competitor('5', { status: 'DidNotStart', timeSeconds: null, finishTime: null, startTime: null }),
  competitor('6', { classKey: '2', entryId: null, organisation: null, card: null }),
  competitor('7', { classKey: '3', team: { key: 't1', leg: 2 } }),
  competitor('8', { classKey: '3', team: { key: 't1', leg: 1 } }),
];

const teams: IofExportTeam[] = [
  {
    key: 't1',
    classKey: '3',
    name: 'CHC 1',
    bibNumber: 101,
    entryId: { value: 'T1', type: 'OFeed' },
  },
];

describe('IOF XML 3.0 documents', () => {
  it('ranks OK times with shared places and orders the rest by status', () => {
    const ranked = rankIofClass(competitors.filter(value => value.classKey === '1'));
    expect(
      ranked.map(entry => [entry.competitor.key, entry.position, entry.timeBehindSeconds])
    ).toEqual([
      ['2', 1, 0],
      ['3', 1, 0],
      ['1', 3, 115],
      ['4', null, null],
      ['5', null, null],
    ]);
  });

  it('builds a valid start list', async () => {
    const xml = render(buildIofStartList({ ...header, classes, competitors, teams }));
    await expectValid(xml);
    expect(xml).toContain('creator="OFeed 1.10.0"');
    expect(xml).toContain('iofVersion="3.0"');
    expect(xml).toContain('<Class xmlns:ofeed="https://ofeed.live/xml/extensions/1"');
    expect(xml).toContain('<ofeed:StartMode>StartList</ofeed:StartMode>');
    expect(xml).toContain('<ofeed:Class id="1" awardedPlaces="3" status="NORMAL"/>');
    expect(xml).toContain('<Id type="CZE">CHC8501</Id>');
    expect(xml).toContain('<EntryId type="ORIS">E1</EntryId>');
    expect(xml).toContain('<StartTime>2026-05-17T10:01:00.0+02:00</StartTime>');
    expect(xml).toContain('<Position lng="16.2232" lat="49.9968"/>');
    expect(xml).toContain('Oblastní žebříček &amp; "Sprint" &lt;A&gt;');
    // Team members follow the leg order.
    expect(xml.indexOf('Runner8')).toBeLessThan(xml.indexOf('Runner7'));
  });

  it('builds a valid result list with places, time behind and splits', async () => {
    const xml = render(buildIofResultList({ ...header, classes, competitors, teams }));
    await expectValid(xml);
    expect(xml).toMatch(/<TimeBehind>115<\/TimeBehind>\s*<Position>3<\/Position>/);
    expect(xml).toContain('<SplitTime status="Missing">');
    expect(xml).toContain('<FinishTime>2026-05-17T10:31:15.4+02:00</FinishTime>');
    // Unordered classes carry no places.
    const unordered = xml.slice(
      xml.indexOf('<Name>H10N</Name>'),
      xml.indexOf('<Name>Štafety</Name>')
    );
    expect(unordered).not.toContain('<Position>');
    expect(unordered).toContain('<Time>1815</Time>');
  });

  it('drops times for UnorderedNoTimes classes', async () => {
    const xml = render(
      buildIofResultList({
        ...header,
        classes: [{ key: '2', name: 'H10N', resultListMode: 'UnorderedNoTimes' }],
        competitors: [competitor('6', { classKey: '2' })],
      })
    );
    await expectValid(xml);
    expect(xml).not.toContain('<Time>1815</Time>');
    expect(xml).not.toContain('<FinishTime>');
    expect(xml).not.toContain('<SplitTime');
    expect(xml).toContain('<Status>OK</Status>');
  });

  it('builds a valid entry list', async () => {
    const xml = render(
      buildIofEntryList({
        ...header,
        classes,
        competitors: competitors.map(value => ({ ...value, entryTime: at('07:00:00') })),
      })
    );
    await expectValid(xml);
    expect(xml).toContain('<Id type="ORIS">E1</Id>');
    expect(xml).toContain('<EntryTime>2026-05-17T09:00:00.0+02:00</EntryTime>');
  });

  it('builds valid course data with control positions and skips courses IOF cannot hold', async () => {
    const input: IofCourseDataInput = {
      ...header,
      maps: [
        {
          id: 1,
          scale: 10000,
          topLeft: { x: 0, y: 297, unit: 'mm' },
          bottomRight: { x: 210, y: 0, unit: 'mm' },
        },
      ],
      controls: [
        { code: 'S1', type: 'Start', position: { lat: 49.99, lng: 16.22, alt: 310 } },
        {
          code: '31',
          name: 'Kámen',
          position: { lat: 49.991, lng: 16.221 },
          mapPosition: { x: 12.5, y: 40.25, unit: 'mm' },
          extension: { radio: true },
        },
        { code: 'F1', type: 'Finish' },
      ],
      courses: [
        {
          id: { value: '7', type: 'OFeed' },
          name: 'A',
          courseFamily: 'A',
          length: 4200,
          climb: 120,
          mapId: 1,
          numberOfCompetitors: 5,
          controls: [
            { controlCode: 'S1', type: 'Start' },
            {
              controlCode: '31',
              type: 'Control',
              legLength: 350,
              mapText: '1',
              randomOrder: true,
              specialInstruction: 'TapedRoute',
              tapedRouteLength: 80,
            },
            { controlCode: 'F1', type: 'Finish', legLength: 120 },
          ],
        },
        { name: 'Empty', controls: [{ controlCode: 'S1', type: 'Start' }] },
      ],
      classAssignments: [
        {
          classId: { value: '501', type: 'ORIS' },
          className: 'D21',
          courseName: 'A',
          numberOfCompetitors: 5,
        },
      ],
    };
    const xml = render(buildIofCourseData(input));
    await expectValid(xml);
    expect(xml).toContain('<Position lng="16.221" lat="49.991"/>');
    expect(xml).toContain('<MapPosition x="12.5" y="40.25" unit="mm"/>');
    expect(xml).toContain('<ofeed:Control radio="true"/>');
    expect(xml).toContain('specialInstruction="TapedRoute"');
    expect(xml).not.toContain('<Name>Empty</Name>');
  });

  it('stays valid with the minimum of data', async () => {
    const minimal = { ...header, event: { name: 'X' } };
    await expectValid(render(buildIofStartList({ ...minimal, classes: [], competitors: [] })));
    await expectValid(render(buildIofResultList({ ...minimal, classes: [], competitors: [] })));
    await expectValid(render(buildIofEntryList({ ...minimal, classes: [], competitors: [] })));
    await expectValid(
      render(
        buildIofCourseData({
          ...minimal,
          maps: [],
          controls: [],
          courses: [],
          classAssignments: [],
        })
      )
    );
  });
});
