/**
 * Split (leg) times.
 *
 * - `punchTimeMs` is the raw punch instant; `cumulativeMs` is punch minus the start used.
 * - `legMs` is the time from the previous position's punch (or the start, for position 1).
 * - A missing, wrong-order or time-less punch makes BOTH adjacent legs `null`: the leg into
 *   that position has no end, and the following leg has no beginning. The legs are not merged
 *   into one longer leg, because such a leg is not comparable with other competitors.
 *   Cumulative times of later positions are still reported.
 * - Splits keep raw millisecond values; leg ranking truncates to the ruleset precision.
 */

import type { PositionMatch } from './course.js';
import { compareStrings, itemAt } from './internal.js';
import { competitionRanks } from './ranking.js';
import { truncateToPrecision } from './time.js';

export interface SplitTime {
  readonly position: number;
  readonly controlCode: number;
  readonly punchTimeMs: number | null;
  readonly legMs: number | null;
  readonly cumulativeMs: number | null;
}

function difference(later: number | null, earlier: number | null): number | null {
  return later === null || earlier === null ? null : later - earlier;
}

export function computeSplits(
  startMs: number | null,
  positions: readonly PositionMatch[]
): SplitTime[] {
  let previous: number | null = startMs;
  return positions.map(match => {
    const split: SplitTime = {
      position: match.position,
      controlCode: match.controlCode,
      punchTimeMs: match.timeMs,
      legMs: difference(match.timeMs, previous),
      cumulativeMs: difference(match.timeMs, startMs),
    };
    previous = match.timeMs;
    return split;
  });
}

/** Leg from the last control (or the start, for a course without controls) to the finish. */
export function computeFinishLeg(
  startMs: number | null,
  splits: readonly SplitTime[],
  finishMs: number | null
): number | null {
  const last = splits[splits.length - 1];
  return difference(finishMs, last === undefined ? startMs : last.punchTimeMs);
}

export interface CompetitorSplits {
  readonly competitorId: string;
  readonly splits: readonly SplitTime[];
  readonly finishLegMs?: number | null;
}

export interface LegAnalysis {
  /** Comparable leg identity: position plus from/to codes (`S` = start, `F` = finish). */
  readonly legKey: string;
  readonly position: number;
  readonly isFinishLeg: boolean;
  readonly legMs: number | null;
  /** Leg truncated to the ranking precision. */
  readonly rankedLegMs: number | null;
  readonly legRank: number | null;
  readonly legBehindMs: number | null;
}

export interface CompetitorSplitAnalysis {
  readonly competitorId: string;
  readonly legs: readonly LegAnalysis[];
}

export interface SplitAnalysisOptions {
  readonly tiesShareRank?: boolean;
}

interface PendingLeg {
  legKey: string;
  position: number;
  isFinishLeg: boolean;
  legMs: number | null;
  rankedLegMs: number | null;
}

function legsOf(competitor: CompetitorSplits, precisionMs: number): PendingLeg[] {
  const legs: PendingLeg[] = [];
  let fromCode = 'S';
  for (const split of competitor.splits) {
    legs.push({
      legKey: `${split.position}:${fromCode}-${split.controlCode}`,
      position: split.position,
      isFinishLeg: false,
      legMs: split.legMs,
      rankedLegMs: split.legMs === null ? null : truncateToPrecision(split.legMs, precisionMs),
    });
    fromCode = String(split.controlCode);
  }
  if (competitor.finishLegMs !== undefined) {
    const finishLeg = competitor.finishLegMs;
    legs.push({
      legKey: `${competitor.splits.length + 1}:${fromCode}-F`,
      position: competitor.splits.length + 1,
      isFinishLeg: true,
      legMs: finishLeg,
      rankedLegMs: finishLeg === null ? null : truncateToPrecision(finishLeg, precisionMs),
    });
  }
  return legs;
}

/**
 * Ranks every leg within a class. A leg is compared only among competitors that ran the same
 * leg (same position and codes, so forked variants are not mixed) and have a time for it.
 * Callers decide which competitors to include (e.g. all finishers, or only status OK).
 */
export function analyzeClassSplits(
  competitors: readonly CompetitorSplits[],
  precisionMs: number,
  options: SplitAnalysisOptions = {}
): CompetitorSplitAnalysis[] {
  const tiesShareRank = options.tiesShareRank ?? true;
  const pending = competitors.map(competitor => legsOf(competitor, precisionMs));

  const byKey = new Map<string, { competitorIndex: number; legIndex: number; time: number }[]>();
  pending.forEach((legs, competitorIndex) => {
    legs.forEach((leg, legIndex) => {
      if (leg.rankedLegMs === null) return;
      const list = byKey.get(leg.legKey) ?? [];
      list.push({ competitorIndex, legIndex, time: leg.rankedLegMs });
      byKey.set(leg.legKey, list);
    });
  });

  const rankOf = new Map<string, { rank: number; behind: number }>();
  for (const entries of byKey.values()) {
    entries.sort(
      (a, b) =>
        a.time - b.time ||
        compareStrings(
          itemAt(competitors, a.competitorIndex).competitorId,
          itemAt(competitors, b.competitorIndex).competitorId
        )
    );
    const ranks = competitionRanks(
      entries.map(entry => entry.time),
      tiesShareRank
    );
    const best = itemAt(entries, 0).time;
    entries.forEach((entry, index) => {
      rankOf.set(`${entry.competitorIndex}/${entry.legIndex}`, {
        rank: itemAt(ranks, index),
        behind: entry.time - best,
      });
    });
  }

  return competitors.map((competitor, competitorIndex) => ({
    competitorId: competitor.competitorId,
    legs: itemAt(pending, competitorIndex).map((leg, legIndex) => {
      const ranking = rankOf.get(`${competitorIndex}/${legIndex}`);
      return {
        ...leg,
        legRank: ranking?.rank ?? null,
        legBehindMs: ranking?.behind ?? null,
      };
    }),
  }));
}
