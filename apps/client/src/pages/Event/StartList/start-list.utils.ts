import { CombinedGraphQLErrors } from '@apollo/client';
import {
  generateStartListInputSchema,
  type GenerateStartListInput,
  type StartCompetitionLevelValue,
  type StartDrawMethodValue,
} from '@repo/shared';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

import type {
  StartListRevision,
  StartListSetup,
  StartListStart,
} from './start-list.gql';

const DAY_MS = 86_400_000;

// ─── Times ──────────────────────────────────────────────────────────────────

export const clock = (value: string | number, timezone: string) =>
  formatInTimeZone(value, timezone, 'HH:mm:ss');

const CLOCK = /^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

/**
 * Time of day in the event time zone → instant. The day is that of the zero
 * time; a time more than 12 h before it belongs to the next day, so night
 * events can start past midnight.
 */
export function parseClock(
  text: string,
  zeroTime: string,
  timezone: string
): string | null {
  const match = CLOCK.exec(text.trim());
  if (!match) return null;
  const [, hours = '', minutes = '', seconds = '00'] = match;
  const day = formatInTimeZone(zeroTime, timezone, 'yyyy-MM-dd');
  const at = fromZonedTime(
    `${day}T${hours.padStart(2, '0')}:${minutes}:${seconds}`,
    timezone
  ).getTime();
  const next = at < Date.parse(zeroTime) - DAY_MS / 2 ? at + DAY_MS : at;
  return new Date(next).toISOString();
}

/** "2" → 120, "1:30" → 90; null when invalid or longer than an hour. */
export function parseInterval(text: string): number | null {
  const match = /^(\d{1,2})(?::([0-5]\d))?$/.exec(text.trim());
  if (!match) return null;
  const seconds = Number(match[1]) * 60 + Number(match[2] ?? 0);
  return seconds >= 1 && seconds <= 3600 ? seconds : null;
}

export function formatInterval(seconds: number): string {
  const rest = seconds % 60;
  const minutes = Math.floor(seconds / 60);
  return rest === 0
    ? String(minutes)
    : `${minutes}:${String(rest).padStart(2, '0')}`;
}

// ─── People ─────────────────────────────────────────────────────────────────

export function nameOf(
  person: { firstname: string | null; lastname: string | null },
  unknown: string
): string {
  return (
    [person.lastname, person.firstname].filter(Boolean).join(' ') || unknown
  );
}

// ─── Draw form ──────────────────────────────────────────────────────────────

/** Texts as typed; parsed by `toGenerateInput`. */
export interface DrawDraftClass {
  classId: number;
  corridorId: string;
  interval: string;
  drawMethod: StartDrawMethodValue;
  firstStart: string;
  vacantBefore: string;
  vacantAfter: string;
  /** Off: the class is not drawn and its start times stay as they are. */
  draw: boolean;
}

/** A physical start; the draft has none when the event has only one. */
export interface DrawDraftStart {
  id: string;
  /** Start name of the classes; empty for the unnamed start. */
  name: string;
  /** Earliest start of the whole start; empty: the zero time. */
  firstStart: string;
}

export interface DrawDraftCorridor {
  id: string;
  name: string;
  /** Empty when the event has one start. */
  startId: string;
  /** Most starts in one interval; empty: unlimited. */
  maxPerStart: string;
}

export interface DrawDraft {
  zeroTime: string;
  seed: string;
  firstBib: string;
  rulesetId: string;
  competitionLevel: StartCompetitionLevelValue | '';
  starts: DrawDraftStart[];
  corridors: DrawDraftCorridor[];
  classes: DrawDraftClass[];
}

const DEFAULT_INTERVAL = '2';

export function rulesetOf(setup: StartListSetup, rulesetId: string) {
  const wanted = setup.rulesetId ?? rulesetId;
  return (
    setup.rulesets.find(item => item.id === wanted) ??
    setup.rulesets.find(item => item.id === 'recreational') ??
    setup.rulesets[0]
  );
}

type SetupClass = StartListSetup['classes'][number];

/**
 * Starts of the event: the distinct start names of the classes that can be
 * drawn, the unnamed one first. One name means one start, which is not listed.
 */
export function drawStarts(setup: StartListSetup): DrawDraftStart[] {
  const names = [
    ...new Set(
      setup.classes
        .filter(item => item.competitorCount > 0)
        .map(item => item.startName)
    ),
  ].sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)));
  return names.length < 2
    ? []
    : names.map((name, index) => ({
        id: `S${index + 1}`,
        name,
        firstStart: '',
      }));
}

/** Id of the start of a class; empty when the event has one start. */
export function startIdOf(
  draft: Pick<DrawDraft, 'starts'>,
  item: Pick<SetupClass, 'startName'> | undefined
): string {
  return (
    draft.starts.find(start => start.name === (item?.startName ?? ''))?.id ?? ''
  );
}

export const corridorsOf = (
  draft: Pick<DrawDraft, 'corridors'>,
  startId: string
) => draft.corridors.filter(item => item.startId === startId);

/** Starts from the shown revision, so a redraw keeps the configuration. */
export function initialDraft(
  setup: StartListSetup,
  previous: StartListRevision | null,
  timezone: string
): DrawDraft {
  const ruleset = rulesetOf(setup, previous?.summary.rulesetId ?? '');
  const method = ruleset?.defaultDrawMethod ?? 'RANDOM';
  const known = new Map(previous?.classes.map(item => [item.classId, item]));
  const skipped = new Set(previous?.skippedClassIds ?? []);
  const starts = drawStarts(setup).map(start => {
    const before = previous?.startDefinitions.find(
      item => item.name === start.name
    );
    return {
      ...start,
      firstStart: before?.firstStart ? clock(before.firstStart, timezone) : '',
    };
  });
  const previousStartName = (corridor: { startLocationId: string | null }) =>
    previous?.startDefinitions.find(
      item => item.id === corridor.startLocationId
    )?.name;
  const corridors: DrawDraftCorridor[] = [];
  const addCorridor = (startId: string, startName: string | undefined) => {
    const old = (previous?.corridors ?? []).filter(
      item =>
        !corridors.some(used => used.id === item.id) &&
        (startName === undefined || previousStartName(item) === startName)
    );
    if (old.length === 0) {
      const id = nextCorridorId(corridors);
      corridors.push({ id, name: id, startId, maxPerStart: '' });
      return;
    }
    for (const item of old) {
      corridors.push({
        id: item.id,
        name: item.name,
        startId,
        maxPerStart: item.maxPerStart === null ? '' : String(item.maxPerStart),
      });
    }
  };
  if (starts.length === 0) addCorridor('', undefined);
  for (const start of starts) addCorridor(start.id, start.name);
  const draft = { starts, corridors };
  return {
    zeroTime: clock(previous?.zeroTime ?? setup.zeroTime, timezone),
    seed: '',
    firstBib: previous?.firstBibNumber ? String(previous.firstBibNumber) : '',
    rulesetId: ruleset?.id ?? '',
    competitionLevel:
      (previous?.summary.competitionLevel as StartCompetitionLevelValue) ?? '',
    starts,
    corridors,
    classes: setup.classes
      .filter(item => item.competitorCount > 0)
      .map(item => {
        const last = known.get(item.classId);
        const own = corridorsOf(draft, startIdOf(draft, item));
        return {
          classId: item.classId,
          corridorId:
            own.find(corridor => corridor.id === last?.corridorId)?.id ??
            own[0]?.id ??
            corridors[0]!.id,
          interval: last
            ? formatInterval(last.intervalSeconds)
            : DEFAULT_INTERVAL,
          drawMethod: last?.drawMethod ?? method,
          firstStart: last?.firstStart ? clock(last.firstStart, timezone) : '',
          vacantBefore: String(last?.vacantSlotsBefore ?? 0),
          vacantAfter: String(last?.vacantSlotsAfter ?? 0),
          draw: !skipped.has(item.classId),
        };
      }),
  };
}

export function nextCorridorId(corridors: readonly { id: string }[]): string {
  const used = new Set(corridors.map(item => item.id));
  let id = corridors.length + 1;
  while (used.has(String(id))) id += 1;
  return String(id);
}

/**
 * Spreads classes over the corridors of their start by starting time: classes
 * on the same course stay together (they must not start at the same time
 * anyway), the longest group goes to the least occupied corridor. Classes that
 * are not drawn keep their corridor and do not count.
 */
export function distributeClasses(
  draft: DrawDraft,
  setup: StartListSetup
): DrawDraftClass[] {
  const info = new Map(setup.classes.map(item => [item.classId, item]));
  const corridorOf = new Map<number, string>();
  const startIds =
    draft.starts.length === 0 ? [''] : draft.starts.map(item => item.id);
  for (const startId of startIds) {
    const groups = new Map<string, { classIds: number[]; load: number }>();
    for (const item of draft.classes) {
      const detail = info.get(item.classId);
      if (!item.draw || startIdOf(draft, detail) !== startId) continue;
      const { courseId = null, competitorCount = 0 } = detail ?? {};
      const key = courseId === null ? `class-${item.classId}` : `${courseId}`;
      const group = groups.get(key) ?? { classIds: [], load: 0 };
      group.classIds.push(item.classId);
      group.load +=
        (competitorCount +
          (Number(item.vacantBefore) || 0) +
          (Number(item.vacantAfter) || 0)) *
        (parseInterval(item.interval) ?? 120);
      groups.set(key, group);
    }
    const loads = corridorsOf(draft, startId).map(item => ({
      id: item.id,
      load: 0,
    }));
    if (loads.length === 0) continue;
    for (const group of [...groups.values()].sort((a, b) => b.load - a.load)) {
      const target = loads.reduce((least, item) =>
        item.load < least.load ? item : least
      );
      target.load += group.load;
      for (const classId of group.classIds) corridorOf.set(classId, target.id);
    }
  }
  return draft.classes.map(item => ({
    ...item,
    corridorId: corridorOf.get(item.classId) ?? item.corridorId,
  }));
}

const count = (text: string) =>
  text.trim() === ''
    ? 0
    : /^\d+$/.test(text.trim())
      ? Number(text)
      : Number.NaN;

/** Validated input, or null: the form marks the fields that do not parse. */
export function toGenerateInput(
  draft: DrawDraft,
  setup: StartListSetup,
  eventId: string,
  timezone: string
): GenerateStartListInput | null {
  const zeroTime = parseClock(draft.zeroTime, setup.zeroTime, timezone);
  if (!zeroTime) return null;
  const at = (text: string) =>
    text.trim() === '' ? null : parseClock(text, zeroTime, timezone);
  const drawn = draft.classes.filter(item => item.draw);
  const firstStarts = drawn.map(item => at(item.firstStart));
  if (
    drawn.some(
      (item, index) => item.firstStart.trim() !== '' && !firstStarts[index]
    )
  ) {
    return null;
  }
  const startTimes = draft.starts.map(item => at(item.firstStart));
  if (
    draft.starts.some(
      (item, index) => item.firstStart.trim() !== '' && !startTimes[index]
    ) ||
    draft.corridors.some(
      item =>
        item.maxPerStart.trim() !== '' &&
        !/^[1-9]\d{0,3}$/.test(item.maxPerStart.trim())
    )
  ) {
    return null;
  }
  const input = {
    eventId,
    zeroTime,
    ...(draft.seed.trim() ? { seed: draft.seed.trim() } : {}),
    ...(draft.firstBib.trim() ? { firstBibNumber: count(draft.firstBib) } : {}),
    ...(setup.rulesetId === null && draft.rulesetId
      ? { rulesetId: draft.rulesetId }
      : {}),
    ...(setup.competitionLevel === null && draft.competitionLevel
      ? { competitionLevel: draft.competitionLevel }
      : {}),
    starts: draft.starts.map((item, index) => ({
      id: item.id,
      name: item.name,
      ...(startTimes[index] ? { firstStart: startTimes[index] } : {}),
    })),
    corridors: draft.corridors.map(item => ({
      id: item.id,
      name: item.name.trim(),
      ...(item.startId ? { startLocationId: item.startId } : {}),
      ...(item.maxPerStart.trim()
        ? { maxPerStart: Number(item.maxPerStart) }
        : {}),
    })),
    classes: drawn.map((item, index) => ({
      classId: item.classId,
      corridorId: item.corridorId,
      intervalSeconds: parseInterval(item.interval) ?? Number.NaN,
      drawMethod: item.drawMethod,
      ...(firstStarts[index] ? { firstStart: firstStarts[index] } : {}),
      vacantSlotsBefore: count(item.vacantBefore),
      vacantSlotsAfter: count(item.vacantAfter),
    })),
    skippedClassIds: draft.classes
      .filter(item => !item.draw)
      .map(item => item.classId),
  };
  // Only checked here: the server converts the same input again.
  return generateStartListInputSchema.safeParse(input).success ? input : null;
}

// ─── Edits ──────────────────────────────────────────────────────────────────

export interface StartChange {
  competitorId: number;
  startTime: string | null;
}

export function swapChanges(
  a: StartListStart,
  b: StartListStart
): StartChange[] {
  return [
    { competitorId: a.competitorId, startTime: b.startTime },
    { competitorId: b.competitorId, startTime: a.startTime },
  ];
}

// ─── Timeline ───────────────────────────────────────────────────────────────

export interface TimelineLane {
  classId: number;
  className: string;
  starts: { at: number; blocked: boolean }[];
  vacancies: number[];
  from: number;
  to: number;
}

export interface Timeline {
  from: number;
  to: number;
  /** Full quarter hours (or coarser) inside the range. */
  ticks: number[];
  corridors: { id: string; name: string; lanes: TimelineLane[] }[];
}

const MINUTE = 60_000;

/** Null when nobody has a start. */
export function buildTimeline(revision: StartListRevision): Timeline | null {
  const times = [...revision.starts, ...revision.vacancies].map(item =>
    Date.parse(item.startTime)
  );
  if (times.length === 0) return null;
  const { first, last } = times.reduce(
    (range, time) => ({
      first: Math.min(range.first, time),
      last: Math.max(range.last, time),
    }),
    { first: Number.POSITIVE_INFINITY, last: Number.NEGATIVE_INFINITY }
  );
  const from = Math.floor(first / (5 * MINUTE)) * 5 * MINUTE;
  const to = Math.ceil((last + MINUTE) / (5 * MINUTE)) * 5 * MINUTE;
  const step =
    [5, 10, 15, 30, 60, 120].find(
      minutes => (to - from) / (minutes * MINUTE) <= 12
    ) ?? 240;
  const ticks: number[] = [];
  for (
    let tick = Math.ceil(from / (step * MINUTE)) * step * MINUTE;
    tick <= to;
    tick += step * MINUTE
  ) {
    ticks.push(tick);
  }
  const blocked = new Set(
    revision.violations
      .filter(item => item.blocking)
      .flatMap(item => item.competitorIds)
  );
  const lanes = new Map<number, TimelineLane & { corridorId: string }>();
  for (const item of revision.classes) {
    lanes.set(item.classId, {
      classId: item.classId,
      className: item.className ?? `#${item.classId}`,
      corridorId: item.corridorId,
      starts: [],
      vacancies: [],
      from: Number.POSITIVE_INFINITY,
      to: Number.NEGATIVE_INFINITY,
    });
  }
  const extend = (classId: number, at: number) => {
    const lane = lanes.get(classId);
    if (lane) {
      lane.from = Math.min(lane.from, at);
      lane.to = Math.max(lane.to, at);
    }
    return lane;
  };
  for (const item of revision.starts) {
    const at = Date.parse(item.startTime);
    extend(item.classId, at)?.starts.push({
      at,
      blocked: blocked.has(item.competitorId),
    });
  }
  for (const item of revision.vacancies) {
    const at = Date.parse(item.startTime);
    extend(item.classId, at)?.vacancies.push(at);
  }
  return {
    from,
    to,
    ticks,
    corridors: revision.corridors.map(corridor => ({
      ...corridor,
      lanes: [...lanes.values()]
        .filter(
          lane => lane.corridorId === corridor.id && Number.isFinite(lane.from)
        )
        .sort((a, b) => a.from - b.from || a.classId - b.classId),
    })),
  };
}

// ─── Errors ─────────────────────────────────────────────────────────────────

export function errorCode(error: unknown): string | null {
  if (!CombinedGraphQLErrors.is(error)) return null;
  const code = error.errors[0]?.extensions?.['code'];
  return typeof code === 'string' ? code : null;
}
