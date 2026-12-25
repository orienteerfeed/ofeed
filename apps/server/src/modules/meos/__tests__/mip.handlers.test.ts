import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockPrisma = vi.hoisted(() => ({
  eventMeosBinding: { findFirst: vi.fn() },
  eventPassword: { findFirst: vi.fn() },
  protocol: { findMany: vi.fn() },
  competitor: { findMany: vi.fn() },
  event: { findUniqueOrThrow: vi.fn() },
  punch: { findMany: vi.fn() },
}));
const mockNoteMeosPoll = vi.hoisted(() => vi.fn());

vi.mock('../../live-status/live-status.meos.js', () => ({ noteMeosPoll: mockNoteMeosPoll }));

vi.mock('../../../utils/context.js', () => ({ default: mockPrisma }));

vi.mock('../../../lib/crypto/encryption.js', () => ({
  decrypt: vi.fn((buf: Buffer) => buf.toString('utf8')),
  decodeBase64: vi.fn((s: string) => Buffer.from(s, 'base64')),
}));

import { Hono } from 'hono';
import { registerMeosMipHandler } from '../mip.handlers.js';

function buildApp() {
  const app = new Hono();
  const subRouter = new Hono();
  registerMeosMipHandler(subRouter as never);
  app.route('/rest/v1/meos', subRouter);
  return app;
}

const ACTIVE_EVENT_PASSWORD = {
  password: Buffer.from('secret').toString('base64'),
  expiresAt: new Date('2999-01-01T00:00:00.000Z'),
};

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.eventMeosBinding.findFirst.mockResolvedValue({ id: 42, eventId: 'event-1' });
  mockPrisma.eventPassword.findFirst.mockResolvedValue(ACTIVE_EVENT_PASSWORD);
  mockPrisma.protocol.findMany.mockResolvedValue([]);
  mockPrisma.competitor.findMany.mockResolvedValue([]);
  mockPrisma.event.findUniqueOrThrow.mockResolvedValue({ timezone: 'Europe/Prague' });
  mockPrisma.punch.findMany.mockResolvedValue([]);
});

function poll(headers: Record<string, string> = {}) {
  return buildApp().request('/rest/v1/meos/mip', {
    method: 'GET',
    headers,
  });
}

describe('GET /rest/v1/meos/mip', () => {
  it('returns 400 with empty MIP XML when competition header is missing', async () => {
    const res = await poll({ lastid: '17' });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/text\/xml/);
    expect(await res.text()).toContain('status="BADCMP"');
  });

  it('uses the MeOS binding event for authorization and response data', async () => {
    mockPrisma.eventMeosBinding.findFirst.mockResolvedValue(null);

    const res = await poll({ competition: '42', lastid: '0', pwd: 'secret' });

    expect(res.status).toBe(200);
    expect(await res.text()).toContain('status="BADCMP"');
    expect(mockPrisma.eventMeosBinding.findFirst).toHaveBeenCalledWith({
      where: { id: 42 },
      select: { id: true, eventId: true },
    });
  });

  it('returns BADPWD when pwd header is missing', async () => {
    const res = await poll({ competition: '42', lastid: '0' });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/text\/xml/);
    expect(await res.text()).toContain('status="BADPWD"');
  });

  it('returns BADPWD when the event password does not match', async () => {
    const res = await poll({ competition: '42', lastid: '0', pwd: 'wrong' });

    expect(res.status).toBe(200);
    expect(await res.text()).toContain('status="BADPWD"');
  });

  it('returns BADPWD when no EventPassword is configured', async () => {
    mockPrisma.eventPassword.findFirst.mockResolvedValue(null);

    const res = await poll({ competition: '42', lastid: '0', pwd: 'secret' });

    expect(res.status).toBe(200);
    expect(await res.text()).toContain('status="BADPWD"');
  });

  it('returns BADPWD when EventPassword is expired', async () => {
    mockPrisma.eventPassword.findFirst.mockResolvedValue({
      password: Buffer.from('secret').toString('base64'),
      expiresAt: new Date('2000-01-01T00:00:00.000Z'),
    });

    const res = await poll({ competition: '42', lastid: '0', pwd: 'secret' });

    expect(res.status).toBe(200);
    expect(await res.text()).toContain('status="BADPWD"');
  });

  it('sends known competitors only their changes and new ones in full', async () => {
    const row = (
      id: number,
      competitorId: number,
      type: string,
      newValue: string,
      previousValue: string | null = null,
    ) => ({
      id,
      competitorId,
      type,
      previousValue,
      newValue,
      createdAt: new Date('2026-06-14T08:00:00.000Z'),
    });
    mockPrisma.protocol.findMany.mockResolvedValue([
      row(5, 101, 'status_change', 'DidNotStart'),
      row(6, 101, 'si_card_change', '12345'),
      row(7, 102, 'status_change', 'OK'),
      row(8, 103, 'status_change', 'Active', 'DidNotStart'),
      row(9, 104, 'status_change', 'Active', 'Inactive'),
      row(10, 104, 'start_time_change', ''),
      row(11, 104, 'note_change', ''),
    ]);
    mockPrisma.competitor.findMany.mockResolvedValue([
      {
        id: 101,
        externalId: '23',
        firstname: 'Olof',
        lastname: 'Snowman',
        nationality: 'SWE',
        card: 12345,
        bibNumber: 77,
        rankingPoints: 1501,
        note: 'Fast & steady',
        status: 'DidNotStart',
        organisation: { name: 'IF Thor' },
        class: {
          externalId: '17',
          name: 'H21',
        },
      },
      {
        id: 102,
        externalId: 'ext&2',
        firstname: 'Elsa',
        lastname: 'Queen',
        nationality: null,
        card: null,
        bibNumber: null,
        rankingPoints: null,
        note: null,
        status: 'OK',
        organisation: { name: 'Arendal <Wayfinders>' },
        class: {
          externalId: null,
          name: 'Open',
        },
      },
      {
        id: 103,
        externalId: '24',
        firstname: 'Anna',
        lastname: 'Active',
        nationality: 'CZE',
        card: 98765,
        bibNumber: 88,
        rankingPoints: null,
        note: 'Checked in',
        status: 'Active',
        organisation: null,
        class: {
          externalId: '17',
          name: 'H21',
        },
      },
      {
        id: 104,
        externalId: '25',
        firstname: 'No',
        lastname: 'Card',
        nationality: null,
        card: null,
        bibNumber: 89,
        startTime: new Date('2026-06-14T08:05:00.000Z'),
        rankingPoints: null,
        note: null,
        status: 'Active',
        organisation: null,
        class: {
          externalId: '17',
          name: 'H21',
        },
      },
    ]);

    const res = await poll({ competition: '42', lastid: '4', pwd: 'secret' });
    const text = await res.text();

    expect(res.status).toBe(200);
    expect(text).toContain('xmlns="http://www.melin.nu/mip"');
    expect(text).toContain('firstid="5"');
    expect(text).toContain('lastid="11"');
    // Known to MeOS: identity plus changed fields only.
    expect(text).toContain(
      '<entry localId="23" classid="17"><name>Snowman, Olof</name><status>NS</status><card>12345</card></entry>',
    );
    // Not known to MeOS yet: everything.
    expect(text).toContain('<entry id="102" extId="ext&amp;2" classname="Open">');
    expect(text).toContain('<club>Arendal &lt;Wayfinders&gt;</club>');
    // Checking in clears an earlier DNS.
    expect(text).toContain(
      '<entry localId="24" classid="17"><name>Active, Anna</name><status>UN</status></entry>',
    );
    expect(text).toContain(
      '<entry localId="25" classid="17"><name>Card, No</name><starttime>10:05:00</starttime><text></text></entry>',
    );
    expect(text).toContain('<p code="0" card="98765" time="360000" type="check"/>');
    expect(text).toContain('<p code="0" sno="89" time="360000" type="check"/>');

    expect(mockPrisma.protocol.findMany).toHaveBeenCalledWith({
      where: {
        eventId: 'event-1',
        id: { gt: 4 },
        OR: [
          {
            origin: { not: 'IT' },
            type: {
              in: [
                'competitor_create',
                'class_change',
                'firstname_change',
                'lastname_change',
                'bibNumber_change',
                'nationality_change',
                'organisation_change',
                'short_name_change',
                'si_card_change',
                'status_change',
                'start_time_change',
                'note_change',
              ],
            },
          },
          { origin: 'IT', type: 'punch_store' },
        ],
      },
      orderBy: { id: 'asc' },
      take: 500,
      select: {
        id: true,
        competitorId: true,
        type: true,
        previousValue: true,
        newValue: true,
        createdAt: true,
      },
    });
  });

  it('forwards radio punches as <p> in event local time without a competitor snapshot', async () => {
    const punchValue = (punchId: number, controlCode: number) =>
      JSON.stringify({
        punchId,
        card: 2055123,
        controlCode,
        punchTime: '2026-06-14T08:00:00.500Z',
        source: 'SRR',
      });
    mockPrisma.protocol.findMany.mockResolvedValue([
      { id: 5, competitorId: 101, type: 'punch_store', newValue: punchValue(1, 31) },
      { id: 6, competitorId: 101, type: 'punch_store', newValue: punchValue(2, -1) },
      { id: 7, competitorId: 101, type: 'punch_store', newValue: 'not json' },
    ]);
    mockPrisma.event.findUniqueOrThrow.mockResolvedValue({ timezone: 'Europe/Prague' });
    mockPrisma.punch.findMany.mockResolvedValue([
      { id: 2, card: 2055123, controlCode: -1, punchTime: new Date('2026-06-14T08:00:00.500Z') },
      { id: 1, card: 2055123, controlCode: 31, punchTime: new Date('2026-06-14T08:00:00.000Z') },
    ]);

    const text = await (await poll({ competition: '42', lastid: '4', pwd: 'secret' })).text();

    expect(text).toContain('lastid="7"');
    expect(text).toContain(
      '<p code="31" card="2055123" time="360000"/><p code="0" card="2055123" time="360005" type="finish"/>',
    );
    expect(text).not.toContain('<entry');
  });

  it('records the poll as device activity only after authentication', async () => {
    await poll({ competition: '42', lastid: '0', pwd: 'wrong' });
    expect(mockNoteMeosPoll).not.toHaveBeenCalled();

    await poll({ competition: '42', lastid: '0', pwd: 'secret' });
    expect(mockNoteMeosPoll).toHaveBeenCalledWith(mockPrisma, 'event-1', 42);
  });

  it('keeps incoming lastid when there are no changes', async () => {
    const res = await poll({ competition: '42', lastid: '8', pwd: 'secret' });
    const text = await res.text();

    expect(res.status).toBe(200);
    expect(text).toContain('lastid="8"');
    expect(text).not.toContain('<entry');
  });

  it.each([
    ['DidNotFinish', 'NF'],
    ['OverTime', 'MX'],
    ['NotCompeting', 'NC'],
    ['Cancelled', 'CC'],
  ])('sends %s with the MeOS status code %s', async (status, code) => {
    mockPrisma.protocol.findMany.mockResolvedValue([
      {
        id: 5,
        competitorId: 101,
        type: 'status_change',
        previousValue: 'Active',
        newValue: status,
      },
    ]);
    mockPrisma.competitor.findMany.mockResolvedValue([
      {
        id: 101,
        externalId: '23',
        firstname: 'Olof',
        lastname: 'Snowman',
        status,
        class: { externalId: '17', name: 'H21' },
      },
    ]);

    const text = await (await poll({ competition: '42', lastid: '4', pwd: 'secret' })).text();

    expect(text).toContain(`<status>${code}</status>`);
  });

  // https://github.com/orienteerfeed/ofeed/issues/723: MeOS kept DNS after the start corrected it.
  it.each([
    ['OK or late start', 'Active', [['DidNotStart', 'Active']]],
    [
      'OK after unchecking',
      'Active',
      [
        ['DidNotStart', 'Inactive'],
        ['Inactive', 'Active'],
      ],
    ],
    ['unchecked', 'Inactive', [['DidNotStart', 'Inactive']]],
  ])('clears a DNS in MeOS when the start changes it to %s', async (_label, status, steps) => {
    mockPrisma.protocol.findMany.mockResolvedValue(
      steps.map(([previousValue, newValue], index) => ({
        id: 5 + index,
        competitorId: 101,
        type: 'status_change',
        previousValue,
        newValue,
        createdAt: new Date('2026-06-14T08:00:00.000Z'),
      })),
    );
    mockPrisma.competitor.findMany.mockResolvedValue([
      {
        id: 101,
        externalId: '23',
        firstname: 'Olof',
        lastname: 'Snowman',
        card: 12345,
        status,
        class: { externalId: '17', name: 'H21' },
      },
    ]);

    const text = await (await poll({ competition: '42', lastid: '4', pwd: 'secret' })).text();

    expect(text).toContain('<status>UN</status>');
    expect(text).not.toContain('<status>NS</status>');
  });
});
