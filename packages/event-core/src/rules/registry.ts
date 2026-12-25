import {
  TIMING_PRECISION_MS,
  type RuleReference,
  type Ruleset,
  type RuleViolation,
  type TimingPrecision,
} from './types.js';

const CZ_RULES = 'CSOS-PRAVIDLA-OB';
const CZ_RULES_VERSION = '2026 (platnost od 1. 2. 2026)';
const CZ_DIRECTIVE_A = 'CSOS-SMERNICE-A';
const CZ_DIRECTIVE_A_VERSION = '2026 (platnost od 1. 2. 2026)';

function cz(article: string, interpretation: string): RuleReference {
  return { document: CZ_RULES, documentVersion: CZ_RULES_VERSION, article, interpretation };
}

function czA(article: string, interpretation: string): RuleReference {
  return {
    document: CZ_DIRECTIVE_A,
    documentVersion: CZ_DIRECTIVE_A_VERSION,
    article,
    interpretation,
  };
}

/**
 * Czech foot orienteering rules 2026 for standard individual interval-start
 * competitions. Source: https://ob.ceskyorientak.cz (Pravidla OB 2026,
 * Směrnice A 2026). Competition regulations (Soutěžní řád) add stricter
 * requirements per competition level; those are not encoded here.
 */
export const CZ_OB_2026: Ruleset = Object.freeze({
  id: 'cz-ob',
  version: '2026.1',
  validFrom: '2026-02-01',
  name: {
    cs: 'Pravidla OB ČSOS 2026 – závod jednotlivců',
    en: 'Czech Orienteering Rules 2026 – individual',
  },
  support: 'PARTIAL',
  limitations: [
    'Only individual races with interval, free or punching start are evaluated.',
    'Relays, knock-out sprint, multi-stage handicap starts and stage-balanced drawing (10.3) are not supported.',
    'Competition regulations (Soutěžní řád) and regional implementing rules add level-specific requirements that are not encoded.',
    'Daylight constraints (4.1) and expected winning times (12.9–12.12) are not validated.',
  ],
  startList: {
    drawWithinClass: true,
    equalIntervalWithinClass: true,
    sharedCourseGapIntervalMultiple: 2,
    allowedDrawMethods: ['RANDOM', 'RANDOM_CLUB_SEPARATION', 'BALANCED_CLUB_DISTRIBUTION'],
    defaultDrawMethod: 'RANDOM_CLUB_SEPARATION',
  },
  timing: {
    officialPrecisionMs: 1000,
    defaultPrecision: 'SECONDS',
    allowedPrecisions: ['SECONDS'],
    tiesShareRank: true,
    lateStartPolicy: 'SCHEDULED_START',
    missingPunchRequiresRefereeDecision: true,
    defaultTimeLimitPercentOfLongestWinningTime: 200,
  },
  controls: { minCode: 31, maxCode: 599, rejectRotationallyAmbiguousCodes: true },
  punching: { allowedSystems: ['MECHANICAL', 'SPORTIDENT_CONTACT', 'SPORTIDENT_AIR'] },
  references: {
    'start.drawWithinClass': cz(
      '10.2',
      'Interval start order is drawn per class; a course shared by several classes is drawn class by class.'
    ),
    'start.equalInterval': cz(
      '10.1',
      'Competitors of one class start at the same interval in an interval start.'
    ),
    'start.sharedCourseGap': cz(
      '10.2',
      'Between classes on the same course at least twice the longer start interval must stay free.'
    ),
    'start.lateOwnFault': cz(
      '19.7',
      'A competitor late through their own fault starts as soon as possible; the scheduled start is used for the result.'
    ),
    'start.lateOrganizerFault': cz(
      '19.8',
      'A competitor late through the organizer fault is assigned a new start time.'
    ),
    'timing.wholeSeconds': cz('21.9', 'Finish time is measured in whole seconds.'),
    'timing.resultTime': cz(
      '21.11',
      'Result time is finish minus start, presented in minutes and seconds.'
    ),
    'timing.ties': cz('22.2', 'Equal result times share the place; following places are skipped.'),
    'timing.noRankDsqDnf': cz(
      '22.5',
      'Disqualified competitors and competitors who did not finish receive no place.'
    ),
    'timing.timeLimit': cz(
      '12.13',
      'Time limit is usually 200 % of the longest expected winning time; exceeding it should disqualify.'
    ),
    'timing.missingPunch': cz(
      '17.4',
      'A missing punch disqualifies unless it is proven with certainty not to be the competitor fault.'
    ),
    'timing.wrongOrder': cz('17.6', 'Skipped controls or wrong order disqualify.'),
    'timing.finishPunch': czA(
      '11',
      'When SPORTident measures finish time, not punching the finish unit disqualifies.'
    ),
    'timing.backupEvidence': czA(
      '9',
      'Backup evidence (referee, camera, unit memory) is admissible only in exceptional, proven cases.'
    ),
    'controls.codeRange': cz(
      '16.5',
      'Control codes below 31, above 599 and codes confusable when rotated are not allowed.'
    ),
    'punching.allowedSystems': czA(
      '1',
      'Only mechanical punching, SPORTident (contact) and SPORTident Air+ are approved.'
    ),
    'competitor.singleClass': cz('7.6', 'A competitor starts in only one class per event.'),
  },
}) as Ruleset;

/** Club trainings and recreational events: no federation constraints, organizer defaults. */
export const RECREATIONAL_2026: Ruleset = Object.freeze({
  id: 'recreational',
  version: '2026.1',
  validFrom: '2026-01-01',
  name: { cs: 'Trénink / rekreační závod', en: 'Training / recreational event' },
  support: 'SUPPORTED',
  limitations: [
    'No federation rules are enforced; results are not suitable for ranking submissions.',
  ],
  startList: {
    drawWithinClass: true,
    equalIntervalWithinClass: false,
    sharedCourseGapIntervalMultiple: 0,
    allowedDrawMethods: ['RANDOM', 'RANDOM_CLUB_SEPARATION', 'BALANCED_CLUB_DISTRIBUTION'],
    defaultDrawMethod: 'RANDOM',
  },
  timing: {
    officialPrecisionMs: 1000,
    defaultPrecision: 'SECONDS',
    // Training events may time sprints or short loops in tenths or hundredths.
    allowedPrecisions: ['SECONDS', 'TENTHS', 'HUNDREDTHS'],
    tiesShareRank: true,
    lateStartPolicy: 'SCHEDULED_START',
    missingPunchRequiresRefereeDecision: true,
    defaultTimeLimitPercentOfLongestWinningTime: null,
  },
  controls: { minCode: 1, maxCode: 1023, rejectRotationallyAmbiguousCodes: false },
  punching: {
    allowedSystems: [
      'MECHANICAL',
      'SPORTIDENT_CONTACT',
      'SPORTIDENT_AIR',
      'EMIT',
      'RFID',
      'MANUAL',
    ],
  },
  references: {},
}) as Ruleset;

/** IOF foot orienteering rules: recognised but not implemented. */
export const IOF_FOOT_UNSUPPORTED: Ruleset = Object.freeze({
  id: 'iof-foot',
  version: '0.0.0',
  validFrom: '2026-01-01',
  name: { cs: 'Pravidla IOF (nepodporováno)', en: 'IOF Foot Orienteering rules (unsupported)' },
  support: 'UNSUPPORTED',
  limitations: [
    'IOF competition rules are not implemented. Start lists and results cannot be marked compliant.',
  ],
  startList: CZ_OB_2026.startList,
  timing: CZ_OB_2026.timing,
  controls: CZ_OB_2026.controls,
  punching: CZ_OB_2026.punching,
  references: {},
}) as Ruleset;

const RULESETS: readonly Ruleset[] = [CZ_OB_2026, RECREATIONAL_2026, IOF_FOOT_UNSUPPORTED];

export function listRulesets(): readonly Ruleset[] {
  return RULESETS;
}

export class UnknownRulesetError extends Error {
  constructor(id: string, version: string) {
    super(`Unknown ruleset ${id}@${version}`);
    this.name = 'UnknownRulesetError';
  }
}

/** Resolves the exact version persisted on an event. Never falls back to a newer version. */
export function getRuleset(id: string, version: string): Ruleset {
  const ruleset = RULESETS.find(item => item.id === id && item.version === version);
  if (!ruleset) {
    throw new UnknownRulesetError(id, version);
  }
  return ruleset;
}

/** Latest supported version of a ruleset family, for new events. */
export function latestRuleset(id: string): Ruleset | null {
  const candidates = RULESETS.filter(item => item.id === id).sort((a, b) =>
    a.validFrom < b.validFrom ? 1 : -1
  );
  return candidates[0] ?? null;
}

const ROTATION: Readonly<Record<string, string>> = {
  '0': '0',
  '1': '1',
  '6': '9',
  '8': '8',
  '9': '6',
};

/**
 * True when the code reads as a different number after a 180° rotation, e.g.
 * 66↔99, 68↔89, 161↔191 (CZ 16.5). Interpretation: every digit must be
 * rotatable, the rotated value has no leading zero and differs from the code.
 */
export function isRotationallyAmbiguous(code: number): boolean {
  const digits = String(code);
  let rotated = '';
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    const mapped = ROTATION[digits[index] as string];
    if (mapped === undefined) {
      return false;
    }
    rotated += mapped;
  }
  return !rotated.startsWith('0') && rotated !== digits;
}

export function validateControlCode(ruleset: Ruleset, code: number): RuleViolation[] {
  const violations: RuleViolation[] = [];
  const subject = { controlCodes: [String(code)] };
  if (
    !Number.isInteger(code) ||
    code < ruleset.controls.minCode ||
    code > ruleset.controls.maxCode
  ) {
    violations.push({
      code: 'CONTROL_CODE_RANGE',
      strength: 'MANDATORY',
      ruleKey: 'controls.codeRange',
      message: `Control code ${code} is outside ${ruleset.controls.minCode}–${ruleset.controls.maxCode}.`,
      subjects: subject,
    });
  }
  if (ruleset.controls.rejectRotationallyAmbiguousCodes && isRotationallyAmbiguous(code)) {
    violations.push({
      code: 'CONTROL_CODE_ROTATION',
      strength: 'MANDATORY',
      ruleKey: 'controls.codeRange',
      message: `Control code ${code} can be confused with another code when rotated.`,
      subjects: subject,
    });
  }
  return violations;
}

export function isPunchingSystemAllowed(
  ruleset: Ruleset,
  system: Ruleset['punching']['allowedSystems'][number]
): boolean {
  return ruleset.punching.allowedSystems.includes(system);
}

export interface ResolvedTimingPrecision {
  precision: TimingPrecision;
  precisionMs: number;
  /** Set when the requested precision is not allowed by the ruleset. */
  violation: RuleViolation | null;
}

/**
 * Resolves the precision an event uses for official times. `null` selects the
 * ruleset default. A precision the ruleset does not allow yields a MANDATORY
 * violation; the caller must reject the setting instead of silently falling back.
 */
export function resolveTimingPrecision(
  ruleset: Ruleset,
  requested: TimingPrecision | null
): ResolvedTimingPrecision {
  const precision = requested ?? ruleset.timing.defaultPrecision;
  const allowed = ruleset.timing.allowedPrecisions.includes(precision);
  const ruleKey = 'timing.wholeSeconds' in ruleset.references ? 'timing.wholeSeconds' : undefined;
  return {
    precision,
    precisionMs: TIMING_PRECISION_MS[precision],
    violation: allowed
      ? null
      : {
          code: 'TIMING_PRECISION_NOT_ALLOWED',
          strength: 'MANDATORY',
          ...(ruleKey ? { ruleKey } : {}),
          message: `Ruleset ${ruleset.id} ${ruleset.version} does not allow ${precision} timing precision.`,
          suggestion: `Use ${ruleset.timing.allowedPrecisions.join(' or ')}.`,
        },
  };
}

/** Maps a millisecond precision back to a named precision, or `null` if it is not one. */
export function timingPrecisionFromMs(precisionMs: number): TimingPrecision | null {
  const entry = Object.entries(TIMING_PRECISION_MS).find(([, ms]) => ms === precisionMs);
  return entry ? (entry[0] as TimingPrecision) : null;
}
