/**
 * Versioned competition rulesets.
 *
 * A ruleset is immutable once published: an event persists `rulesetId` and
 * `rulesetVersion`, so historical start lists and results are always evaluated
 * against the rules that applied when they were produced.
 */

/** How binding a rule is. Mandatory rules can never be relaxed silently. */
export type RuleStrength =
  /** Required by the federation rules; violations block "compliant" status. */
  | 'MANDATORY'
  /** Required for a specific competition level (e.g. championship regulations). */
  | 'COMPETITION'
  /** "Should" in the rules; reported as a warning. */
  | 'RECOMMENDATION'
  /** Organizer choice; reported as information. */
  | 'PREFERENCE';

/** Whether OFeed implements and tests this ruleset. */
export type RulesetSupport = 'SUPPORTED' | 'PARTIAL' | 'UNSUPPORTED';

export interface RuleReference {
  /** Short document identifier, e.g. `CSOS-PRAVIDLA-OB`. */
  document: string;
  /** Document version or validity date as printed. */
  documentVersion: string;
  /** Article or paragraph, e.g. `10.2`. */
  article: string;
  /** Short interpretation used by the implementation. */
  interpretation: string;
}

export type StartDrawMethod = 'RANDOM' | 'RANDOM_CLUB_SEPARATION' | 'BALANCED_CLUB_DISTRIBUTION';

export type PunchingSystem =
  'MECHANICAL' | 'SPORTIDENT_CONTACT' | 'SPORTIDENT_AIR' | 'EMIT' | 'RFID' | 'MANUAL';

/** How a competitor arriving late at the start through their own fault is timed. */
export type LateStartTimingPolicy =
  /** Race time is measured from the scheduled start time (CZ rules 19.7). */
  | 'SCHEDULED_START'
  /** Race time is measured from the observed start. */
  | 'ACTUAL_START';

export interface StartListRules {
  /** Draw order within each class (CZ 10.2). */
  drawWithinClass: boolean;
  /** All competitors of a class start at the same interval (CZ 10.1). */
  equalIntervalWithinClass: boolean;
  /**
   * Minimum free gap between consecutive classes on the same course, expressed
   * as a multiple of the longer start interval of the two classes (CZ 10.2: 2×).
   */
  sharedCourseGapIntervalMultiple: number;
  allowedDrawMethods: readonly StartDrawMethod[];
  defaultDrawMethod: StartDrawMethod;
}

/**
 * Resolution of official result times. Times are always stored as integer
 * milliseconds; the precision only decides truncation, ranking and display.
 */
export type TimingPrecision = 'SECONDS' | 'TENTHS' | 'HUNDREDTHS';

export const TIMING_PRECISIONS: readonly TimingPrecision[] = ['SECONDS', 'TENTHS', 'HUNDREDTHS'];

export const TIMING_PRECISION_MS: Readonly<Record<TimingPrecision, number>> = {
  SECONDS: 1000,
  TENTHS: 100,
  HUNDREDTHS: 10,
};

export interface TimingRules {
  /**
   * Default precision in which finish time is measured and results are ranked
   * (CZ 21.9: whole seconds). Equals `TIMING_PRECISION_MS[defaultPrecision]`.
   */
  officialPrecisionMs: number;
  defaultPrecision: TimingPrecision;
  /** Precisions an event may select under this ruleset. */
  allowedPrecisions: readonly TimingPrecision[];
  /** Equal times share the rank, following ranks are skipped (CZ 22.2). */
  tiesShareRank: boolean;
  lateStartPolicy: LateStartTimingPolicy;
  /** A missing punch is a disqualification unless proven otherwise by a referee (CZ 17.4, Směrnice A 9). */
  missingPunchRequiresRefereeDecision: boolean;
  /** Default time limit as a percentage of the longest expected winning time (CZ 12.13: usually 200 %). */
  defaultTimeLimitPercentOfLongestWinningTime: number | null;
}

export interface ControlRules {
  minCode: number;
  maxCode: number;
  /** Reject codes that read as a different valid code when rotated 180° (CZ 16.5). */
  rejectRotationallyAmbiguousCodes: boolean;
}

export interface PunchingRules {
  allowedSystems: readonly PunchingSystem[];
}

export interface Ruleset {
  id: string;
  version: string;
  /** Validity start, ISO date. */
  validFrom: string;
  name: { cs: string; en: string };
  support: RulesetSupport;
  /** Plain-language description of what is and is not covered. */
  limitations: readonly string[];
  startList: StartListRules;
  timing: TimingRules;
  controls: ControlRules;
  punching: PunchingRules;
  /** Rule key → source reference, used by validators and the traceability matrix. */
  references: Readonly<Record<string, RuleReference>>;
}

/** One finding of a validator, always traceable to a rule. */
export interface RuleViolation {
  /** Stable machine code, e.g. `START_SHARED_COURSE_GAP`. */
  code: string;
  strength: RuleStrength;
  /** Key into `Ruleset.references`, when the violation stems from a federation rule. */
  ruleKey?: string;
  message: string;
  /** Affected entities, e.g. `{ classIds: ['H21'], competitorIds: ['c1'] }`. */
  subjects?: Readonly<Record<string, readonly string[]>>;
  suggestion?: string;
}

export function isBlocking(violation: RuleViolation): boolean {
  return violation.strength === 'MANDATORY' || violation.strength === 'COMPETITION';
}
