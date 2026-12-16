import type { CompetitionLevel, Discipline } from '../rules/competitions.js';
import { isBlocking, type StartDrawMethod } from '../rules/types.js';
import {
  allocateStartSlots,
  DEFAULT_AUTO_PLACEMENT_GRANULARITY_MS,
  type AllocatorClassInput,
} from './allocator.js';
import { canonicalJson, compareCodeUnits, INPUT_HASH_ALGORITHM, stableHash } from './hash.js';
import { createRandom, RANDOM_ALGORITHM_VERSION } from './random.js';
import { getStartDrawStrategy } from './strategies.js';
import type {
  StartAssignment,
  StartListContext,
  StartListValidation,
  VacantStartSlot,
} from './types.js';
import { validateStartList } from './validator.js';

/** Version of the generation pipeline (allocator + record shape). */
export const START_LIST_ENGINE_VERSION = '1.1.0';

export interface StartListGenerationInput extends StartListContext {
  /** Draw seed chosen or recorded by the organizer. */
  seed: string;
  /** Revision of the entry dataset the draw is based on (opaque to the engine). */
  inputRevision: number;
  /** User or process id that triggered the generation. */
  generatedBy: string;
  /** Generation instant, epoch milliseconds (the engine never reads the clock). */
  generatedAtMs: number;
  classOrder?: readonly string[];
  autoPlacementGranularityMs?: number;
  firstBibNumber?: number | null;
}

export interface ClassDrawRecord {
  classId: string;
  algorithmId: StartDrawMethod;
  algorithmVersion: string;
  drawnCompetitors: number;
  remainingClubAdjacencies: number;
}

export interface StartListGenerationParameters {
  engineVersion: string;
  randomAlgorithm: string;
  inputHashAlgorithm: string;
  classOrder: string[];
  autoPlacementGranularityMs: number;
  firstBibNumber: number | null;
  sharedCourseGapIntervalMultiple: number;
}

/** Reproducibility record of one generation; persisted with the start list revision. */
export interface StartListGeneration {
  seed: string;
  rulesetId: string;
  rulesetVersion: string;
  competitionLevel: CompetitionLevel | null;
  discipline: Discipline;
  inputRevision: number;
  /** Stable hash of the normalized input dataset (change detection, not security). */
  inputHash: string;
  parameters: StartListGenerationParameters;
  classDraws: ClassDrawRecord[];
  assignments: StartAssignment[];
  vacancies: VacantStartSlot[];
  validation: StartListValidation;
  generatedBy: string;
  generatedAtMs: number;
}

/**
 * Normalized dataset that determines the output; arrays are sorted so the
 * hash is insensitive to input order as well as object key order.
 */
export function startListInputDataset(input: StartListGenerationInput): unknown {
  return {
    ruleset: { id: input.ruleset.id, version: input.ruleset.version },
    competitionLevel: input.competitionLevel,
    discipline: input.discipline,
    zeroTimeMs: input.zeroTimeMs,
    corridors: input.corridors.slice().sort((a, b) => compareCodeUnits(a.id, b.id)),
    starts: (input.starts ?? []).slice().sort((a, b) => compareCodeUnits(a.id, b.id)),
    classes: input.classes.slice().sort((a, b) => compareCodeUnits(a.classId, b.classId)),
    competitors: input.competitors.slice().sort((a, b) => compareCodeUnits(a.id, b.id)),
    fixedAssignments: (input.fixedAssignments ?? [])
      .slice()
      .sort(
        (a, b) => compareCodeUnits(a.competitorId, b.competitorId) || a.startTimeMs - b.startTimeMs
      ),
    blockedSlots: (input.blockedSlots ?? [])
      .slice()
      .sort(
        (a, b) =>
          compareCodeUnits(a.corridorId, b.corridorId) || a.fromMs - b.fromMs || a.toMs - b.toMs
      ),
  };
}

/** Seed of one class; independent per class so adding a class never reshuffles others. */
export function classDrawSeed(seed: string, classId: string): string {
  return canonicalJson(['class-draw', seed, classId]);
}

/**
 * Draws every class with its configured strategy, allocates start slots and
 * validates the result. Pure and deterministic: identical input, seed and
 * versions yield an identical record. Infeasible input produces violations,
 * never exceptions.
 */
export function generateStartList(input: StartListGenerationInput): StartListGeneration {
  const classes = input.classes.slice().sort((a, b) => compareCodeUnits(a.classId, b.classId));
  const competitors = input.competitors.slice().sort((a, b) => compareCodeUnits(a.id, b.id));
  const fixedIds = new Set((input.fixedAssignments ?? []).map(item => item.competitorId));

  const classDraws: ClassDrawRecord[] = [];
  const allocatorClasses: AllocatorClassInput[] = classes.map(config => {
    const pool = competitors.filter(
      competitor => competitor.classId === config.classId && !fixedIds.has(competitor.id)
    );
    const strategy = getStartDrawStrategy(config.drawMethod);
    const result = strategy.draw(pool, createRandom(classDrawSeed(input.seed, config.classId)));
    classDraws.push({
      classId: config.classId,
      algorithmId: strategy.id,
      algorithmVersion: strategy.version,
      drawnCompetitors: pool.length,
      remainingClubAdjacencies: result.remainingClubAdjacencies,
    });
    return { config, order: result.order };
  });

  const granularity =
    input.autoPlacementGranularityMs !== undefined &&
    Number.isInteger(input.autoPlacementGranularityMs) &&
    input.autoPlacementGranularityMs > 0
      ? input.autoPlacementGranularityMs
      : DEFAULT_AUTO_PLACEMENT_GRANULARITY_MS;
  const firstBibNumber = input.firstBibNumber ?? null;
  const allocation = allocateStartSlots({
    zeroTimeMs: input.zeroTimeMs,
    corridors: input.corridors,
    starts: input.starts ?? [],
    classes: allocatorClasses,
    competitors,
    fixedAssignments: input.fixedAssignments ?? [],
    blockedSlots: input.blockedSlots ?? [],
    sharedCourseGapIntervalMultiple: input.ruleset.startList.sharedCourseGapIntervalMultiple,
    classOrder: input.classOrder ?? [],
    autoPlacementGranularityMs: granularity,
    firstBibNumber,
  });

  const validated = validateStartList(input, {
    assignments: allocation.assignments,
    vacancies: allocation.vacancies,
  });
  const violations = [...allocation.findings, ...validated.violations];
  const validation: StartListValidation = {
    violations,
    compliant: validated.compliant && !allocation.findings.some(isBlocking),
  };

  return {
    seed: input.seed,
    rulesetId: input.ruleset.id,
    rulesetVersion: input.ruleset.version,
    competitionLevel: input.competitionLevel,
    discipline: input.discipline,
    inputRevision: input.inputRevision,
    inputHash: stableHash(startListInputDataset(input)),
    parameters: {
      engineVersion: START_LIST_ENGINE_VERSION,
      randomAlgorithm: RANDOM_ALGORITHM_VERSION,
      inputHashAlgorithm: INPUT_HASH_ALGORITHM,
      classOrder: [...(input.classOrder ?? [])],
      autoPlacementGranularityMs: granularity,
      firstBibNumber,
      sharedCourseGapIntervalMultiple: input.ruleset.startList.sharedCourseGapIntervalMultiple,
    },
    classDraws,
    assignments: allocation.assignments,
    vacancies: allocation.vacancies,
    validation,
    generatedBy: input.generatedBy,
    generatedAtMs: input.generatedAtMs,
  };
}
