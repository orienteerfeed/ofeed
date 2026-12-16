import type { RuleReference, RuleViolation } from './types.js';

/**
 * Competition-level requirements from the Czech Competition Regulations
 * (Soutěžní řád sekce OB ČSOS, in force from 1 Feb 2026). They tighten the
 * base rules for selected competitions. Regional competitions (oblastní)
 * are delegated to regional regulations and add nothing here.
 */

const SR = 'CSOS-SR-OB';
const SR_VERSION = '2026 (účinnost od 1. 2. 2026)';

function sr(article: string, interpretation: string): RuleReference {
  return { document: SR, documentVersion: SR_VERSION, article, interpretation };
}

export type Discipline = 'LONG' | 'MIDDLE' | 'SPRINT' | 'NIGHT' | 'OTHER';

export type CompetitionLevel =
  /** Regional or local race: base rules only. */
  | 'CZ_REGIONAL'
  | 'CZ_ZB'
  | 'CZ_ZA'
  | 'CZ_CP'
  /** Multi-round championships: recognised, not supported by the MVP drawing engine. */
  | 'CZ_MCR';

export type ClubSeparationRequirement =
  /** No requirement; organizer preference only. */
  | 'NONE'
  /** Two competitors of one club must not start consecutively (SŘ II.1.5, IV.2.4). */
  | 'NO_CONSECUTIVE_SAME_CLUB';

export interface CompetitionProfile {
  level: CompetitionLevel;
  supported: boolean;
  clubSeparation: ClubSeparationRequirement;
  clubSeparationReference?: RuleReference;
  /** Minimum interval in seconds for a class with `entrants` entries, or null when unregulated. */
  minimumIntervalSeconds: (discipline: Discipline, entrants: number) => number | null;
  intervalReference?: RuleReference;
  notes: readonly string[];
}

/** SŘ IV.1.4 / IV.2.6 / IV.3.5: long distance interval by number of entrants. */
function longDistanceTable(entrants: number): number {
  if (entrants <= 25) return 300;
  if (entrants <= 40) return 240;
  if (entrants <= 55) return 180;
  return 120;
}

function seriesInterval(discipline: Discipline, entrants: number): number | null {
  switch (discipline) {
    case 'LONG':
      return longDistanceTable(entrants);
    case 'MIDDLE':
      return 120;
    case 'SPRINT':
      return 60;
    default:
      return null;
  }
}

const PROFILES: Readonly<Record<CompetitionLevel, CompetitionProfile>> = {
  CZ_REGIONAL: {
    level: 'CZ_REGIONAL',
    supported: true,
    clubSeparation: 'NONE',
    minimumIntervalSeconds: () => null,
    notes: ['Regional competitions follow regional regulations (SŘ V.1.6), which are not encoded.'],
  },
  CZ_ZB: {
    level: 'CZ_ZB',
    supported: true,
    clubSeparation: 'NONE',
    minimumIntervalSeconds: seriesInterval,
    intervalReference: sr(
      'IV.3.5',
      'ŽB intervals: long 5/4/3/2 min by entrants, middle 2 min, sprint 1 min.'
    ),
    notes: ['SŘ does not require club separation for ŽB; organizers may still choose it.'],
  },
  CZ_ZA: {
    level: 'CZ_ZA',
    supported: false,
    clubSeparation: 'NO_CONSECUTIVE_SAME_CLUB',
    clubSeparationReference: sr(
      'IV.2.4',
      'Order is adjusted so that two competitors of the same club do not start consecutively.'
    ),
    minimumIntervalSeconds: seriesInterval,
    intervalReference: sr(
      'IV.2.6',
      'ŽA intervals: long 5/4/3/2 min by entrants, middle 2 min, sprint 1 min.'
    ),
    notes: [
      'Long and middle ŽA start lists are drawn centrally with series-balanced order (SŘ IV.2.4); OFeed must import them, not draw them.',
    ],
  },
  CZ_CP: {
    level: 'CZ_CP',
    supported: true,
    clubSeparation: 'NONE',
    minimumIntervalSeconds: seriesInterval,
    intervalReference: sr(
      'IV.1.4',
      'ČP intervals: long 5/4/3/2 min by entrants, middle 2 min, sprint 1 min.'
    ),
    notes: [],
  },
  CZ_MCR: {
    level: 'CZ_MCR',
    supported: false,
    clubSeparation: 'NO_CONSECUTIVE_SAME_CLUB',
    clubSeparationReference: sr(
      'II.1.5',
      'If two competitors of one club are drawn consecutively, at least one competitor of another club is placed between them.'
    ),
    minimumIntervalSeconds: discipline => {
      if (discipline === 'SPRINT') return 60;
      if (discipline === 'MIDDLE') return 120;
      if (discipline === 'LONG' || discipline === 'NIGHT') return 180;
      return null;
    },
    intervalReference: sr('II.1.7, II.2.7, II.3.5, II.5.5', 'MČR intervals per discipline.'),
    notes: [
      'MČR qualification heats, finals in reverse qualification order and KO sprint are not supported by the MVP.',
    ],
  },
};

export function getCompetitionProfile(level: CompetitionLevel): CompetitionProfile {
  return PROFILES[level];
}

export function validateClassInterval(
  level: CompetitionLevel,
  discipline: Discipline,
  classId: string,
  entrants: number,
  intervalSeconds: number
): RuleViolation[] {
  const profile = PROFILES[level];
  const minimum = profile.minimumIntervalSeconds(discipline, entrants);
  if (minimum === null || intervalSeconds >= minimum) {
    return [];
  }
  return [
    {
      code: 'START_INTERVAL_TOO_SHORT',
      strength: 'COMPETITION',
      message: `Class ${classId} uses a ${intervalSeconds} s interval; the competition requires at least ${minimum} s for ${entrants} entrants.`,
      subjects: { classIds: [classId] },
      suggestion: `Set the interval to ${minimum} s or more.`,
    },
  ];
}
