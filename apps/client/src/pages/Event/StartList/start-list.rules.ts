import {
  classGaps,
  sortSlots,
  type GridClass,
  type GridSlot,
} from '@repo/event-core';

import type { StartListRevision } from './start-list.gql';

/**
 * One colour per rule, shared by the findings list and the rows of the start
 * table. The colour is never the only sign: rows also carry a marker with the
 * name of the rule and a tooltip with the explanation.
 */
export interface RuleTone {
  /** Row background and the bar on its left edge. */
  row: string;
  /** Swatch of a marker or a legend entry. */
  swatch: string;
}

const TONES = {
  amber: {
    row: 'border-l-4 border-l-amber-500 bg-amber-500/15',
    swatch: 'bg-amber-500',
  },
  orange: {
    row: 'border-l-4 border-l-orange-500 bg-orange-500/15',
    swatch: 'bg-orange-500',
  },
  violet: {
    row: 'border-l-4 border-l-violet-500 bg-violet-500/15',
    swatch: 'bg-violet-500',
  },
  sky: {
    row: 'border-l-4 border-l-sky-500 bg-sky-500/15',
    swatch: 'bg-sky-500',
  },
  red: {
    row: 'border-l-4 border-l-red-500 bg-red-500/15',
    swatch: 'bg-red-500',
  },
  teal: {
    row: 'border-l-4 border-l-teal-500 bg-teal-500/15',
    swatch: 'bg-teal-500',
  },
  pink: {
    row: 'border-l-4 border-l-pink-500 bg-pink-500/15',
    swatch: 'bg-pink-500',
  },
  lime: {
    row: 'border-l-4 border-l-lime-500 bg-lime-500/15',
    swatch: 'bg-lime-500',
  },
  indigo: {
    row: 'border-l-4 border-l-indigo-500 bg-indigo-500/15',
    swatch: 'bg-indigo-500',
  },
  fuchsia: {
    row: 'border-l-4 border-l-fuchsia-500 bg-fuchsia-500/15',
    swatch: 'bg-fuchsia-500',
  },
  cyan: {
    row: 'border-l-4 border-l-cyan-500 bg-cyan-500/15',
    swatch: 'bg-cyan-500',
  },
  rose: {
    row: 'border-l-4 border-l-rose-600 bg-rose-600/15',
    swatch: 'bg-rose-600',
  },
  slate: {
    row: 'border-l-4 border-l-slate-500 bg-slate-500/15',
    swatch: 'bg-slate-500',
  },
} as const satisfies Record<string, RuleTone>;

const RULE_TONE: Record<string, keyof typeof TONES> = {
  START_CLUB_ADJACENT: 'amber',
  START_CORRIDOR_OVERLOADED: 'orange',
  START_SAME_FIRST_CONTROL: 'violet',
  START_CLASS_GAP: 'sky',
  START_SAME_TIME_IN_CLASS: 'red',
  START_SHARED_COURSE_GAP: 'teal',
  START_UNEQUAL_INTERVAL: 'pink',
  START_INTERVAL_TOO_SHORT: 'lime',
  START_OUTSIDE_WINDOW: 'indigo',
  START_IN_BLOCKED_SLOT: 'fuchsia',
  START_BEFORE_ZERO_TIME: 'cyan',
};

/** A rule without an own colour: red when it blocks, grey otherwise. */
export function toneOf(code: string, blocking: boolean): RuleTone {
  return TONES[RULE_TONE[code] ?? (blocking ? 'rose' : 'slate')];
}

export interface RowRule {
  code: string;
  blocking: boolean;
}

/**
 * Rules each competitor of the revision breaks, blocking ones first. A gap in
 * the start grid belongs to the first start after it.
 */
export function competitorRules(
  revision: StartListRevision
): Map<number, RowRule[]> {
  const rules = new Map<number, RowRule[]>();
  const add = (competitorId: number, rule: RowRule) => {
    const list = rules.get(competitorId) ?? [];
    if (!list.some(item => item.code === rule.code)) list.push(rule);
    rules.set(competitorId, list);
  };
  for (const item of [...revision.violations].sort(
    (a, b) => Number(b.blocking) - Number(a.blocking)
  )) {
    for (const id of item.competitorIds) {
      add(id, { code: item.code, blocking: item.blocking });
    }
  }

  const slots: GridSlot[] = sortSlots([
    ...revision.starts.map(item => ({
      classId: String(item.classId),
      corridorId: item.corridorId,
      startTimeMs: Date.parse(item.startTime),
      competitorId: String(item.competitorId),
      clubId: null,
    })),
    ...revision.vacancies.map(item => ({
      classId: String(item.classId),
      corridorId: item.corridorId,
      startTimeMs: Date.parse(item.startTime),
      competitorId: null,
      clubId: null,
    })),
  ]);
  const classes: GridClass[] = revision.classes.map(item => ({
    classId: String(item.classId),
    intervalMs: item.intervalSeconds * 1000,
    firstControl: item.firstControl,
  }));
  for (const gap of classGaps(slots, classes)) {
    for (const slot of slots) {
      if (
        slot.classId === gap.classId &&
        slot.startTimeMs === gap.toMs &&
        slot.competitorId !== null
      ) {
        add(Number(slot.competitorId), {
          code: 'START_CLASS_GAP',
          blocking: false,
        });
      }
    }
  }
  return rules;
}
