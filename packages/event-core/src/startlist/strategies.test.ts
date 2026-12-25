import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { createRandom } from './random.js';
import {
  balancedClubDistributionStrategy,
  countClubAdjacencies,
  isClubSeparationFeasible,
  randomClubSeparationStrategy,
  randomStrategy,
  separateClubs,
  START_DRAW_STRATEGIES,
  type DrawCompetitor,
} from './strategies.js';

function competitors(clubs: readonly (string | null)[]): DrawCompetitor[] {
  return clubs.map((clubId, index) => ({ id: `c${String(index).padStart(3, '0')}`, clubId }));
}

const competitorArbitrary = fc
  .array(fc.option(fc.constantFrom('A', 'B', 'C', 'D', 'E'), { nil: null }), {
    maxLength: 60,
  })
  .map(competitors);

describe('start draw strategies', () => {
  it('exposes exactly the three versioned methods', () => {
    expect(Object.keys(START_DRAW_STRATEGIES).sort()).toEqual([
      'BALANCED_CLUB_DISTRIBUTION',
      'RANDOM',
      'RANDOM_CLUB_SEPARATION',
    ]);
    for (const strategy of Object.values(START_DRAW_STRATEGIES)) {
      expect(strategy.version).toMatch(/\S/);
    }
  });

  it('RANDOM returns a seeded permutation independent of input order', () => {
    const input = competitors(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J']);
    const first = randomStrategy.draw(input, createRandom('s1')).order.map(item => item.id);
    const reversed = randomStrategy
      .draw(input.slice().reverse(), createRandom('s1'))
      .order.map(item => item.id);
    const other = randomStrategy.draw(input, createRandom('s2')).order.map(item => item.id);
    expect(first).toEqual(reversed);
    expect(first).not.toEqual(other);
    expect(first.slice().sort()).toEqual(input.map(item => item.id));
  });

  it('RANDOM_CLUB_SEPARATION applies the SŘ move: the next other-club competitor goes between clubmates', () => {
    const order = competitors(['A', 'A', 'B', 'C']);
    const result = separateClubs(order);
    expect(result.order.map(item => item.clubId)).toEqual(['A', 'B', 'A', 'C']);
    expect(result.remainingClubAdjacencies).toBe(0);
  });

  it('RANDOM_CLUB_SEPARATION removes all pairs when feasible', () => {
    const input = competitors(['A', 'A', 'A', 'A', 'B', 'B', 'C', 'C']);
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const result = randomClubSeparationStrategy.draw(input, createRandom(seed));
      expect(countClubAdjacencies(result.order)).toBe(0);
      expect(result.remainingClubAdjacencies).toBe(0);
    }
  });

  it('never treats competitors without a club as clubmates', () => {
    const input = competitors([null, null, null, null]);
    expect(countClubAdjacencies(input)).toBe(0);
    const result = randomClubSeparationStrategy.draw(input, createRandom('x'));
    expect(result.remainingClubAdjacencies).toBe(0);
  });

  it('reports remaining pairs when one club has more than half of the class', () => {
    const input = competitors(['A', 'A', 'A', 'A', 'A', 'B', 'C']);
    expect(isClubSeparationFeasible(input)).toBe(false);
    const result = randomClubSeparationStrategy.draw(input, createRandom('x'));
    expect(result.remainingClubAdjacencies).toBeGreaterThan(0);
    expect(result.remainingClubAdjacencies).toBe(countClubAdjacencies(result.order));
    // Best effort: 5 A's with only 2 separators leave exactly 2 pairs.
    expect(result.remainingClubAdjacencies).toBe(2);
  });

  it('BALANCED_CLUB_DISTRIBUTION spreads a large club evenly over the class', () => {
    const clubs = [
      ...Array<string>(10).fill('A'),
      ...Array.from({ length: 20 }, (_, i) => `x${i}`),
    ];
    const input = competitors(clubs);
    const result = balancedClubDistributionStrategy.draw(input, createRandom('balanced'));
    const positions = result.order.flatMap((item, index) => (item.clubId === 'A' ? [index] : []));
    expect(positions).toHaveLength(10);
    // Each third of the 30-place order holds 3–4 of the 10 clubmates.
    for (const third of [0, 1, 2]) {
      const inThird = positions.filter(position => Math.floor(position / 10) === third).length;
      expect(inThird).toBeGreaterThanOrEqual(3);
      expect(inThird).toBeLessThanOrEqual(4);
    }
    expect(result.remainingClubAdjacencies).toBe(0);
  });

  it('property: every strategy returns a permutation and counts pairs truthfully', () => {
    fc.assert(
      fc.property(competitorArbitrary, fc.string(), (input, seed) => {
        for (const strategy of Object.values(START_DRAW_STRATEGIES)) {
          const result = strategy.draw(input, createRandom(seed));
          expect(result.order.map(item => item.id).sort()).toEqual(input.map(item => item.id));
          if (strategy.id !== 'RANDOM') {
            expect(result.remainingClubAdjacencies).toBe(countClubAdjacencies(result.order));
          }
        }
      })
    );
  });

  it('property: separation leaves no pair whenever no club exceeds ceil(n/2)', () => {
    fc.assert(
      fc.property(competitorArbitrary, fc.string(), (input, seed) => {
        fc.pre(isClubSeparationFeasible(input));
        for (const strategy of [randomClubSeparationStrategy, balancedClubDistributionStrategy]) {
          expect(strategy.draw(input, createRandom(seed)).remainingClubAdjacencies).toBe(0);
        }
      }),
      { numRuns: 300 }
    );
  });
});
