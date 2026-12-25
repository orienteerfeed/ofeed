import {
  classGaps,
  clubNeighbours,
  corridorLoads,
  corridorLimit,
  firstControlClashes,
  sortSlots,
  type GridClass,
  type GridSlot,
  type StartCorridor,
} from '@repo/event-core';

import type { StartListRevision } from './start-list.gql';

/**
 * The drawn start list seen by start interval and by class, with the findings
 * a start list should be checked for. All rules come from `@repo/event-core`
 * (the same code the server validates with), so the page and the findings of
 * the revision cannot disagree.
 */

export interface OverviewItem {
  /** Null for a reserved vacant slot. */
  competitorId: number | null;
  classId: number;
  className: string;
  /** Null for a reserved vacant slot. */
  name: string | null;
  club: string | null;
  control: string | null;
}

export interface OverviewClash {
  control: string;
  classNames: string[];
}

export interface IntervalRow {
  key: string;
  timeMs: number;
  corridorId: string;
  corridorName: string;
  count: number;
  /** Null: unlimited. */
  limit: number | null;
  overloaded: boolean;
  items: OverviewItem[];
  clashes: OverviewClash[];
}

export interface IntervalGroup {
  /** Empty when the event has one start. */
  startId: string;
  startName: string;
  rows: IntervalRow[];
  /** The most loaded interval of every corridor of the start. */
  busiest: { corridorName: string; count: number; timeMs: number }[];
}

export interface ClassRow {
  key: string;
  kind: 'start' | 'vacancy' | 'gap';
  timeMs: number;
  corridorName: string;
  item: OverviewItem | null;
  /** Gap: intervals without a start. */
  missing: number;
  /** Starts directly after a clubmate. */
  club: boolean;
  overload: { count: number; limit: number } | null;
  clash: OverviewClash | null;
}

export interface ClassBlock {
  classId: number;
  className: string;
  intervalSeconds: number;
  firstControl: string | null;
  starts: number;
  rows: ClassRow[];
  warnings: number;
}

export interface OverviewSummary {
  overloaded: number;
  sameControl: number;
  gaps: number;
  clubmates: number;
}

export interface Overview {
  intervals: IntervalGroup[];
  classes: ClassBlock[];
  summary: OverviewSummary;
}

const slotKey = (
  slot: Pick<
    GridSlot,
    'classId' | 'corridorId' | 'startTimeMs' | 'competitorId'
  >
) =>
  `${slot.classId}|${slot.corridorId}|${slot.startTimeMs}|${slot.competitorId ?? ''}`;

const loadKey = (corridorId: string, timeMs: number) =>
  `${corridorId}|${timeMs}`;

export const hasWarning = (row: IntervalRow) =>
  row.overloaded || row.clashes.length > 0;

export const classRowHasWarning = (row: ClassRow) =>
  row.kind === 'gap' || row.club || row.overload !== null || row.clash !== null;

/** Every interval and class of the revision, with the warnings of both views. */
export function buildOverview(
  revision: StartListRevision,
  unknownName: string
): Overview {
  const corridors: StartCorridor[] = revision.corridors.map(item => ({
    id: item.id,
    name: item.name,
    startLocationId: item.startLocationId,
    maxPerStart: item.maxPerStart,
  }));
  const classes: GridClass[] = revision.classes.map(item => ({
    classId: String(item.classId),
    intervalMs: item.intervalSeconds * 1000,
    firstControl: item.firstControl,
  }));
  const classNames = new Map(
    revision.classes.map(item => [
      String(item.classId),
      item.className ?? `#${item.classId}`,
    ])
  );
  const controlOf = new Map(
    revision.classes.map(item => [String(item.classId), item.firstControl])
  );
  const corridorNames = new Map(corridors.map(item => [item.id, item.name]));
  const people = new Map(
    revision.starts.map(item => [
      String(item.competitorId),
      {
        name:
          [item.lastname, item.firstname].filter(Boolean).join(' ') ||
          unknownName,
        club: item.organisation,
      },
    ])
  );
  const slots: GridSlot[] = sortSlots([
    ...revision.starts.map(item => ({
      classId: String(item.classId),
      corridorId: item.corridorId,
      startTimeMs: Date.parse(item.startTime),
      competitorId: String(item.competitorId),
      clubId: item.organisationId === null ? null : String(item.organisationId),
    })),
    ...revision.vacancies.map(item => ({
      classId: String(item.classId),
      corridorId: item.corridorId,
      startTimeMs: Date.parse(item.startTime),
      competitorId: null,
      clubId: null,
    })),
  ]);

  const itemOf = (slot: GridSlot): OverviewItem => {
    const person =
      slot.competitorId === null ? undefined : people.get(slot.competitorId);
    return {
      competitorId:
        slot.competitorId === null ? null : Number(slot.competitorId),
      classId: Number(slot.classId),
      className: classNames.get(slot.classId) ?? `#${slot.classId}`,
      name: slot.competitorId === null ? null : (person?.name ?? unknownName),
      club: person?.club ?? null,
      control: controlOf.get(slot.classId) ?? null,
    };
  };

  const clashes = firstControlClashes(slots, corridors, classes);
  const clashOf = new Map<string, OverviewClash>();
  for (const clash of clashes) {
    const value = {
      control: clash.firstControl,
      classNames: clash.classIds.map(id => classNames.get(id) ?? `#${id}`),
    };
    for (const slot of clash.slots) clashOf.set(slotKey(slot), value);
  }
  const loads = corridorLoads(slots);
  const overloaded = new Map<string, { count: number; limit: number }>();
  for (const load of loads) {
    const limit = corridorLimit(
      corridors.find(item => item.id === load.corridorId)
    );
    if (limit !== null && load.slots.length > limit) {
      overloaded.set(loadKey(load.corridorId, load.startTimeMs), {
        count: load.slots.length,
        limit,
      });
    }
  }

  // By interval: one group per start, in the order of the starts.
  const startOf = (corridorId: string) =>
    revision.corridors.find(item => item.id === corridorId)?.startLocationId ??
    '';
  const groups: IntervalGroup[] = (
    revision.startDefinitions.length === 0
      ? [{ id: '', name: '' }]
      : revision.startDefinitions
  ).map(start => {
    const rows = loads
      .filter(load => startOf(load.corridorId) === start.id)
      .map((load): IntervalRow => {
        const over = overloaded.get(loadKey(load.corridorId, load.startTimeMs));
        const seen = new Set<OverviewClash>();
        for (const slot of load.slots) {
          const clash = clashOf.get(slotKey(slot));
          if (clash) seen.add(clash);
        }
        return {
          key: loadKey(load.corridorId, load.startTimeMs),
          timeMs: load.startTimeMs,
          corridorId: load.corridorId,
          corridorName: corridorNames.get(load.corridorId) ?? load.corridorId,
          count: load.slots.length,
          limit: corridorLimit(
            corridors.find(item => item.id === load.corridorId)
          ),
          overloaded: over !== undefined,
          items: load.slots.map(itemOf),
          clashes: [...seen],
        };
      });
    const busiest = [
      ...rows
        .reduce((best, row) => {
          const current = best.get(row.corridorId);
          if (!current || row.count > current.count)
            best.set(row.corridorId, row);
          return best;
        }, new Map<string, IntervalRow>())
        .values(),
    ].map(row => ({
      corridorName: row.corridorName,
      count: row.count,
      timeMs: row.timeMs,
    }));
    return { startId: start.id, startName: start.name, rows, busiest };
  });

  // By class.
  const gaps = classGaps(slots, classes);
  const neighbours = clubNeighbours(slots, classes);
  const afterClubmate = new Set(neighbours.map(pair => slotKey(pair.second)));
  const blocks: ClassBlock[] = revision.classes
    .map((config): ClassBlock => {
      const id = String(config.classId);
      const own = slots.filter(slot => slot.classId === id);
      const rows: ClassRow[] = own.map(slot => ({
        key: slotKey(slot),
        kind: slot.competitorId === null ? 'vacancy' : 'start',
        timeMs: slot.startTimeMs,
        corridorName: corridorNames.get(slot.corridorId) ?? slot.corridorId,
        item: itemOf(slot),
        missing: 0,
        club: afterClubmate.has(slotKey(slot)),
        overload:
          overloaded.get(loadKey(slot.corridorId, slot.startTimeMs)) ?? null,
        clash: clashOf.get(slotKey(slot)) ?? null,
      }));
      for (const gap of gaps.filter(item => item.classId === id)) {
        rows.push({
          key: `gap|${id}|${gap.fromMs}`,
          kind: 'gap',
          // Sorts right after the last start before the gap.
          timeMs: gap.fromMs,
          corridorName: '',
          item: null,
          missing: gap.missing,
          club: false,
          overload: null,
          clash: null,
        });
      }
      rows.sort(
        (a, b) =>
          a.timeMs - b.timeMs ||
          (a.kind === 'gap' ? 1 : 0) - (b.kind === 'gap' ? 1 : 0)
      );
      return {
        classId: config.classId,
        className: config.className ?? `#${config.classId}`,
        intervalSeconds: config.intervalSeconds,
        firstControl: config.firstControl,
        starts: own.filter(slot => slot.competitorId !== null).length,
        rows,
        warnings: rows.filter(classRowHasWarning).length,
      };
    })
    .filter(block => block.rows.length > 0)
    .sort(
      (a, b) =>
        (a.rows.find(row => row.kind !== 'gap')?.timeMs ?? 0) -
          (b.rows.find(row => row.kind !== 'gap')?.timeMs ?? 0) ||
        a.className.localeCompare(b.className, undefined, { numeric: true })
    );

  return {
    intervals: groups,
    classes: blocks,
    summary: {
      overloaded: overloaded.size,
      sameControl: clashes.length,
      gaps: gaps.length,
      clubmates: neighbours.length,
    },
  };
}
