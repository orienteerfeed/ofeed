import type { StartDrawMethod } from '../rules/types.js';
import { compareCodeUnits } from './hash.js';
import { shuffle, type Random } from './random.js';

/**
 * Start order drawing within one class (CZ Rules 2026 10.2, ruleset key
 * `start.drawWithinClass`). Strategies only order competitors; times are
 * assigned by the slot allocator.
 */

export interface DrawCompetitor {
  id: string;
  clubId: string | null;
}

export interface DrawResult<T extends DrawCompetitor> {
  order: T[];
  /** Consecutive same-club pairs left in `order` (0 when separation succeeded or was not attempted). */
  remainingClubAdjacencies: number;
}

export interface StartDrawStrategy {
  readonly id: StartDrawMethod;
  /** Bumped whenever the produced order for the same seed changes. */
  readonly version: string;
  draw<T extends DrawCompetitor>(competitors: readonly T[], random: Random): DrawResult<T>;
}

function sameClub(left: DrawCompetitor | undefined, right: DrawCompetitor | undefined): boolean {
  return (
    left !== undefined &&
    right !== undefined &&
    left.clubId !== null &&
    right.clubId !== null &&
    left.clubId === right.clubId
  );
}

/** Number of neighbouring pairs from the same (non-null) club. */
export function countClubAdjacencies(order: readonly DrawCompetitor[]): number {
  let count = 0;
  for (let index = 0; index + 1 < order.length; index += 1) {
    if (sameClub(order[index], order[index + 1])) {
      count += 1;
    }
  }
  return count;
}

/** Largest number of competitors a single club has in the list. */
export function largestClubSize(competitors: readonly DrawCompetitor[]): number {
  const counts = new Map<string, number>();
  let largest = 0;
  for (const competitor of competitors) {
    if (competitor.clubId === null) {
      largest = Math.max(largest, 1);
      continue;
    }
    const count = (counts.get(competitor.clubId) ?? 0) + 1;
    counts.set(competitor.clubId, count);
    largest = Math.max(largest, count);
  }
  return largest;
}

/** Full separation exists iff no club has more than ceil(n / 2) competitors. */
export function isClubSeparationFeasible(competitors: readonly DrawCompetitor[]): boolean {
  return largestClubSize(competitors) <= Math.ceil(competitors.length / 2);
}

function sortedById<T extends DrawCompetitor>(competitors: readonly T[]): T[] {
  return competitors
    .slice()
    .sort(
      (left, right) =>
        compareCodeUnits(left.id, right.id) ||
        compareCodeUnits(left.clubId ?? '', right.clubId ?? '')
    );
}

function moveItem<T>(items: T[], from: number, to: number): void {
  const [item] = items.splice(from, 1);
  if (item !== undefined) {
    items.splice(to, 0, item);
  }
}

/**
 * Repairs consecutive same-club pairs following SŘ 2026 II.1.5 / IV.2.4: when
 * two clubmates are drawn consecutively, the competitor drawn immediately
 * after them (the next one from a different club) is moved between them.
 *
 * Extensions where the SŘ procedure has no forward candidate (the tail
 * consists of one club only):
 * 1. the second clubmate is moved backwards into the first gap whose both
 *    neighbours belong to other clubs;
 * 2. if pairs still remain but full separation is feasible, a deterministic
 *    interleave (largest club first on even positions, then odd positions,
 *    each club keeping its drawn internal order) guarantees zero pairs.
 *
 * Bounded: at most `4 · n + 4` local steps; the interleave is O(n log n).
 */
export function separateClubs<T extends DrawCompetitor>(order: readonly T[]): DrawResult<T> {
  const result = order.slice();
  const maxSteps = 4 * result.length + 4;
  let index = 0;
  for (let step = 0; step < maxSteps && index + 1 < result.length; step += 1) {
    const current = result[index];
    if (!sameClub(current, result[index + 1]) || current === undefined) {
      index += 1;
      continue;
    }
    const club = current.clubId;
    let forward = -1;
    for (let candidate = index + 2; candidate < result.length; candidate += 1) {
      if (result[candidate]?.clubId !== club) {
        forward = candidate;
        break;
      }
    }
    if (forward !== -1) {
      moveItem(result, forward, index + 1);
      index += 1;
      continue;
    }
    let backward = -1;
    for (let gap = 0; gap <= index; gap += 1) {
      const before = gap === 0 ? undefined : result[gap - 1];
      const after = result[gap];
      const beforeOk = before === undefined || before.clubId !== club;
      const afterOk = after !== undefined && after.clubId !== club;
      if (beforeOk && afterOk) {
        backward = gap;
        break;
      }
    }
    if (backward === -1) {
      index += 1;
      continue;
    }
    moveItem(result, index + 1, backward);
    // Everything up to `index + 1` is still pair-free; re-check from there.
    index += 1;
  }

  let remaining = countClubAdjacencies(result);
  if (remaining > 0 && isClubSeparationFeasible(result)) {
    const interleaved = interleaveByClub(result);
    remaining = countClubAdjacencies(interleaved);
    return { order: interleaved, remainingClubAdjacencies: remaining };
  }
  return { order: result, remainingClubAdjacencies: remaining };
}

function interleaveByClub<T extends DrawCompetitor>(order: readonly T[]): T[] {
  const groups: { key: string; firstIndex: number; members: T[] }[] = [];
  const byKey = new Map<string, { key: string; firstIndex: number; members: T[] }>();
  order.forEach((competitor, position) => {
    const key = competitor.clubId === null ? `\u0000${position}` : `c:${competitor.clubId}`;
    let group = byKey.get(key);
    if (group === undefined) {
      group = { key, firstIndex: position, members: [] };
      byKey.set(key, group);
      groups.push(group);
    }
    group.members.push(competitor);
  });
  groups.sort(
    (left, right) =>
      right.members.length - left.members.length || left.firstIndex - right.firstIndex
  );
  const flat = groups.flatMap(group => group.members);
  const result: T[] = new Array<T>(flat.length);
  let position = 0;
  for (const competitor of flat) {
    result[position] = competitor;
    position += 2;
    if (position >= flat.length) {
      position = 1;
    }
  }
  return result;
}

/** RANDOM: plain Fisher–Yates shuffle of the class (competitors sorted by id first). */
export const randomStrategy: StartDrawStrategy = {
  id: 'RANDOM',
  version: '1',
  draw<T extends DrawCompetitor>(competitors: readonly T[], random: Random): DrawResult<T> {
    const order = shuffle(sortedById(competitors), random);
    return { order, remainingClubAdjacencies: 0 };
  },
};

/** RANDOM_CLUB_SEPARATION: shuffle, then repair clubmate pairs (see `separateClubs`). */
export const randomClubSeparationStrategy: StartDrawStrategy = {
  id: 'RANDOM_CLUB_SEPARATION',
  version: '1',
  draw<T extends DrawCompetitor>(competitors: readonly T[], random: Random): DrawResult<T> {
    return separateClubs(shuffle(sortedById(competitors), random));
  },
};

/**
 * BALANCED_CLUB_DISTRIBUTION spreads every club evenly over the class:
 *
 * 1. Group competitors by club; each competitor without a club is its own group.
 * 2. Shuffle the members of every group (seeded).
 * 3. For a group with k members draw one offset u ∈ [0, 1) and give member i
 *    the target position (i + u) / k · n, i.e. the club occupies k evenly spaced
 *    points with a random phase.
 * 4. Sort all competitors by target, breaking ties with a seeded random key
 *    and finally by id.
 * 5. Repair remaining clubmate pairs with `separateClubs`.
 *
 * Groups are processed in sorted key order so the consumed random numbers do
 * not depend on input order.
 */
export const balancedClubDistributionStrategy: StartDrawStrategy = {
  id: 'BALANCED_CLUB_DISTRIBUTION',
  version: '1',
  draw<T extends DrawCompetitor>(competitors: readonly T[], random: Random): DrawResult<T> {
    const sorted = sortedById(competitors);
    const total = sorted.length;
    const groups = new Map<string, T[]>();
    for (const competitor of sorted) {
      const key = competitor.clubId === null ? `n:${competitor.id}` : `c:${competitor.clubId}`;
      const members = groups.get(key);
      if (members === undefined) {
        groups.set(key, [competitor]);
      } else {
        members.push(competitor);
      }
    }
    const keyed: { competitor: T; target: number; tieBreak: number }[] = [];
    const keys = [...groups.keys()].sort(compareCodeUnits);
    for (const key of keys) {
      const members = shuffle(groups.get(key) ?? [], random);
      const phase = random.nextFloat();
      members.forEach((competitor, memberIndex) => {
        keyed.push({
          competitor,
          target: ((memberIndex + phase) / members.length) * total,
          tieBreak: random.nextUint32(),
        });
      });
    }
    keyed.sort(
      (left, right) =>
        left.target - right.target ||
        left.tieBreak - right.tieBreak ||
        compareCodeUnits(left.competitor.id, right.competitor.id)
    );
    return separateClubs(keyed.map(item => item.competitor));
  },
};

export const START_DRAW_STRATEGIES: Readonly<Record<StartDrawMethod, StartDrawStrategy>> = {
  RANDOM: randomStrategy,
  RANDOM_CLUB_SEPARATION: randomClubSeparationStrategy,
  BALANCED_CLUB_DISTRIBUTION: balancedClubDistributionStrategy,
};

export function getStartDrawStrategy(method: StartDrawMethod): StartDrawStrategy {
  return START_DRAW_STRATEGIES[method];
}
