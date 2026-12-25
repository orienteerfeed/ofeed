import {
  EVENT_ID,
  organizerEvent,
  organizerGraphql,
} from './organizer-fixtures';

/** Sample data for the event management screens (invented people). */
const ZERO = Date.parse('2026-12-04T09:00:00.000Z');
const at = (minutes: number) => new Date(ZERO + minutes * 60_000).toISOString();

const PEOPLE = [
  ['Adéla', 'Horáková', 'SK Žabovřesky'],
  ['Barbora', 'Malá', 'OK Lokomotiva Pardubice'],
  ['Dana', 'Veselá', 'SK Žabovřesky'],
  ['Ema', 'Králová', 'TJ Tesla Brno'],
  ['Filip', 'Dvořák', 'TJ Tesla Brno'],
  ['Hynek', 'Pokorný', 'OK Lokomotiva Pardubice'],
  ['Igor', 'Černý', null],
  ['Jakub', 'Beneš', 'SK Žabovřesky'],
] as const;

const classOf = (index: number) => (index < 4 ? 1 : 2);
const runTime = (index: number) => 780 + index * 37;

const reportClass = (id: number, name: string, controls: string[]) => ({
  id,
  name,
  length: 3100 + id * 400,
  climb: 40,
  controlsCount: controls.length,
  resultListMode: 'Default',
  startPlace: null,
  teams: false,
  controls,
});

const CONTROLS = ['31', '45', '52', '38', '100'];

const competitor = (index: number, type: string) => {
  const [firstname, lastname, organisation] = PEOPLE[index]!;
  const missing = index === 3;
  return {
    id: index + 1,
    classId: classOf(index),
    firstname,
    lastname,
    organisation,
    registration: `ZAB0${index}01`,
    card: 8_456_120 + index,
    bibNumber: index + 1,
    startTime: at(index * 2),
    team: null,
    leg: null,
    status: missing ? 'MissingPunch' : 'OK',
    timeSeconds: missing ? null : runTime(index),
    rank: missing ? null : (index % 4) + 1,
    timeBehindSeconds: missing ? null : (index % 4) * 37,
    onCourse:
      type === 'ON_COURSE' ? (index === 0 ? 'STARTED' : 'EXPECTED') : null,
    lastControl: type === 'ON_COURSE' && index === 0 ? '52' : null,
    splits: CONTROLS.map((controlCode, leg) => ({
      controlCode,
      timeSeconds:
        missing && leg === 2
          ? null
          : Math.round((runTime(index) * (leg + 1)) / 6) + ((index * leg) % 5),
    })),
  };
};

export const eventReport = (type: string) => ({
  eventReport: {
    type,
    generatedAt: '2026-12-04T12:15:00.000Z',
    timezone: 'Europe/Prague',
    zeroTime: at(0),
    resultsOfficialAt: null,
    classes: [reportClass(1, 'D21', CONTROLS), reportClass(2, 'H21', CONTROLS)],
    competitors:
      type === 'PAYMENTS'
        ? []
        : PEOPLE.map((_, index) => competitor(index, type)).slice(
            0,
            type === 'ON_COURSE' ? 3 : undefined
          ),
    vacancies:
      type === 'START_LIST'
        ? [
            { classId: 1, startTime: at(11) },
            { classId: 2, startTime: at(13) },
          ]
        : [],
    payments:
      type === 'PAYMENTS'
        ? [
            {
              entryId: 'entry-1',
              paymentReference: '2026120401',
              contactFirstname: 'Ema',
              contactLastname: 'Králová',
              currency: 'CZK',
              totalMinor: 50_000,
              receivedMinor: 25_000,
              outstandingMinor: 25_000,
              competitors: ['Ema Králová (D21)', 'Filip Dvořák (H21)'],
            },
          ]
        : [],
  },
});

// ─── Start list ─────────────────────────────────────────────────────────────

const start = (index: number) => {
  const [firstname, lastname, organisation] = PEOPLE[index]!;
  return {
    competitorId: index + 1,
    classId: classOf(index),
    corridorId: classOf(index) === 1 ? '1' : '2',
    startTime: at((index % 4) * 2 + 10),
    bibNumber: index + 1,
    pinned: false,
    firstname,
    lastname,
    organisation,
    organisationId: PEOPLE.findIndex(item => item[2] === organisation) + 1,
  };
};

/** Server of one start list: the mutations change what the queries answer. */
export function startListServer() {
  let status = 'DRAFT';
  let hash = 'hash-1';
  let starts = PEOPLE.map((_, index) => start(index)).slice(0, 7);
  const unassigned = () =>
    starts.some(item => item.competitorId === 8)
      ? []
      : [
          {
            competitorId: 8,
            classId: 2,
            firstname: 'Jakub',
            lastname: 'Beneš',
            organisation: 'SK Žabovřesky',
          },
        ];
  const violations = () => [
    ...unassigned().map(() => ({
      code: 'START_MISSING_START_TIME',
      strength: 'HARD',
      blocking: true,
      message: 'Competitor 8 has no start time.',
      suggestion: null,
      classIds: [2],
      competitorIds: [8],
      corridorIds: [],
    })),
    {
      code: 'START_CLUB_ADJACENT',
      strength: 'PREFERENCE',
      blocking: false,
      message: 'Two competitors of one club start in succession.',
      suggestion: null,
      classIds: [2],
      competitorIds: [5, 6],
      corridorIds: ['2'],
    },
  ];
  const vacancies = () =>
    [16, 18]
      .map(minutes => at(minutes))
      .filter(
        time =>
          !starts.some(item => item.classId === 2 && item.startTime === time)
      )
      .map(startTime => ({ classId: 2, corridorId: '2', startTime }));
  const summary = () => ({
    __typename: 'StartListRevisionSummary',
    id: 'rev-1',
    revision: 1,
    status,
    seed: 'mcr-sprint-2026',
    rulesetId: 'recreational',
    rulesetVersion: '1',
    competitionLevel: null,
    compliant: unassigned().length === 0,
    assignmentCount: starts.length,
    vacancyCount: vacancies().length,
    blockingCount: unassigned().length,
    warningCount: 1,
    createdAt: '2026-12-01T18:00:00.000Z',
    publishedAt: null,
    lockedAt: null,
  });
  const calls: { name: string; variables: Record<string, unknown> }[] = [];
  const key = { id: 'rev-1' };
  const record = (name: string, variables: Record<string, unknown>) =>
    calls.push({ name, variables });
  const classConfig = (classId: number, className: string) => ({
    classId,
    className,
    corridorId: String(classId),
    intervalSeconds: 120,
    drawMethod: 'RANDOM',
    firstStart: at(10),
    vacantSlotsBefore: 0,
    vacantSlotsAfter: classId === 2 ? 2 : 0,
    firstControl: classId === 2 ? '31' : '32',
  });
  const setupClass = (classId: number, className: string) => ({
    classId,
    className,
    courseId: classId,
    courseName: className,
    startName: '',
    competitorCount: 4,
    windowFrom: null,
    windowTo: null,
  });
  return {
    calls,
    graphql: {
      StartListRevisions: () => ({ startListRevisions: [summary()] }),
      StartListRevision: () => ({
        startListRevision: {
          __typename: 'StartListRevision',
          ...key,
          summary: summary(),
          contentHash: hash,
          inputChanged: false,
          zeroTime: at(0),
          startDefinitions: [],
          skippedClassIds: [],
          corridors: [
            { id: '1', name: '1', startLocationId: null, maxPerStart: null },
            { id: '2', name: '2', startLocationId: null, maxPerStart: 2 },
          ],
          classes: [classConfig(1, 'D21'), classConfig(2, 'H21')],
          firstBibNumber: 1,
          starts,
          vacancies: vacancies(),
          unassigned: unassigned(),
          violations: violations(),
        },
      }),
      StartListSetup: {
        startListSetup: {
          zeroTime: at(0),
          canPublish: true,
          blockedBy: null,
          rulesetId: null,
          competitionLevel: null,
          rulesets: [
            {
              id: 'recreational',
              version: '1',
              nameCs: 'Rekreační závod',
              nameEn: 'Recreational race',
              drawMethods: ['RANDOM', 'RANDOM_CLUB_SEPARATION'],
              defaultDrawMethod: 'RANDOM',
            },
          ],
          classes: [setupClass(1, 'D21'), setupClass(2, 'H21')],
        },
      },
      UpdateStartListRevision: (variables: Record<string, unknown>) => {
        record('update', variables);
        const changes = variables.changes as {
          competitorId: number;
          startTime: string;
        }[];
        for (const change of changes) {
          starts = [
            ...starts.filter(item => item.competitorId !== change.competitorId),
            { ...start(change.competitorId - 1), startTime: change.startTime },
          ];
        }
        hash = 'hash-2';
        status = 'VALIDATED';
        return { updateStartListRevision: key };
      },
      PublishStartListRevision: (variables: Record<string, unknown>) => {
        record('publish', variables);
        status = 'PUBLISHED';
        return { publishStartListRevision: key };
      },
      GenerateStartList: (variables: Record<string, unknown>) => {
        record('generate', variables);
        return { generateStartList: { ...key, summary: summary() } };
      },
    },
  };
}

export const EVENT_PERMISSIONS = [
  'competitors.read',
  'office.read',
  'payments.read',
  'reports.print',
  'results.read',
  'startlist.generate',
  'startlist.lock',
  'startlist.modify',
  'startlist.publish',
  'startlist.read',
  'timing.readout',
];

export const managementGraphql = {
  ...organizerGraphql,
  Event: { event: { ...organizerEvent, sport: { id: 1, name: 'OB' } } },
  MyEventAccess: {
    myEventAccess: {
      eventId: EVENT_ID,
      organizationId: 'org-1',
      roles: ['OWNER'],
      permissions: EVENT_PERMISSIONS,
    },
  },
  EventPrintReport: (variables: Record<string, unknown>) =>
    eventReport(String(variables.type)),
};
