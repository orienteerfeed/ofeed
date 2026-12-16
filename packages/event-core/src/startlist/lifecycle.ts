import { isBlocking } from '../rules/types.js';
import type { StartListValidation } from './types.js';

/**
 * Start list revision lifecycle:
 *
 *   DRAFT ⇄ VALIDATED → PUBLISHED → LOCKED
 *   any non-superseded state → SUPERSEDED (by a newer revision)
 *
 * - Entering VALIDATED or PUBLISHED requires a validation without blocking
 *   violations.
 * - PUBLISHED and LOCKED revisions are immutable; changes need a new revision
 *   that supersedes them. A manual edit of a VALIDATED revision returns it to
 *   DRAFT.
 * - SUPERSEDED is terminal.
 *
 * Expected rejections are returned as results, never thrown.
 */

export type StartListRevisionStatus = 'DRAFT' | 'VALIDATED' | 'PUBLISHED' | 'LOCKED' | 'SUPERSEDED';

export interface StartListRevision {
  revision: number;
  status: StartListRevisionStatus;
  supersededByRevision: number | null;
}

export type LifecycleErrorCode =
  | 'INVALID_TRANSITION'
  | 'VALIDATION_REQUIRED'
  | 'BLOCKING_VIOLATIONS'
  | 'REVISION_IMMUTABLE'
  | 'REVISION_LOCKED'
  | 'INVALID_SUPERSEDING_REVISION';

export interface LifecycleError {
  code: LifecycleErrorCode;
  message: string;
}

export type LifecycleCheck = { ok: true } | { ok: false; error: LifecycleError };
export type LifecycleResult =
  { ok: true; revision: StartListRevision } | { ok: false; error: LifecycleError };

export interface TransitionContext {
  /** Required for transitions to VALIDATED and PUBLISHED. */
  validation?: StartListValidation;
  /** Required for SUPERSEDED: the newer revision number. */
  supersededByRevision?: number;
}

const ALLOWED: Readonly<Record<StartListRevisionStatus, readonly StartListRevisionStatus[]>> = {
  DRAFT: ['VALIDATED', 'SUPERSEDED'],
  VALIDATED: ['DRAFT', 'PUBLISHED', 'SUPERSEDED'],
  PUBLISHED: ['LOCKED', 'SUPERSEDED'],
  LOCKED: ['SUPERSEDED'],
  SUPERSEDED: [],
};

export function createDraftRevision(revision: number): StartListRevision {
  return { revision, status: 'DRAFT', supersededByRevision: null };
}

function reject(code: LifecycleErrorCode, message: string): { ok: false; error: LifecycleError } {
  return { ok: false, error: { code, message } };
}

export function canTransition(
  current: StartListRevision,
  to: StartListRevisionStatus,
  context: TransitionContext = {}
): LifecycleCheck {
  if (!ALLOWED[current.status].includes(to)) {
    return reject(
      'INVALID_TRANSITION',
      `Revision ${current.revision} cannot move from ${current.status} to ${to}.`
    );
  }
  if (to === 'VALIDATED' || to === 'PUBLISHED') {
    if (context.validation === undefined) {
      return reject('VALIDATION_REQUIRED', `Moving to ${to} requires a fresh validation result.`);
    }
    const blocking = context.validation.violations.filter(isBlocking).length;
    if (blocking > 0) {
      return reject(
        'BLOCKING_VIOLATIONS',
        `Revision ${current.revision} has ${blocking} blocking violation(s) and cannot move to ${to}.`
      );
    }
  }
  if (to === 'SUPERSEDED') {
    const newer = context.supersededByRevision;
    if (newer === undefined || !Number.isInteger(newer) || newer <= current.revision) {
      return reject(
        'INVALID_SUPERSEDING_REVISION',
        `Revision ${current.revision} can only be superseded by a newer revision number.`
      );
    }
  }
  return { ok: true };
}

export function transition(
  current: StartListRevision,
  to: StartListRevisionStatus,
  context: TransitionContext = {}
): LifecycleResult {
  const check = canTransition(current, to, context);
  if ('error' in check) {
    return { ok: false, error: check.error };
  }
  return {
    ok: true,
    revision: {
      revision: current.revision,
      status: to,
      supersededByRevision: to === 'SUPERSEDED' ? (context.supersededByRevision ?? null) : null,
    },
  };
}

/**
 * Checks a manual modification (move, swap, add, remove a start) of a
 * revision and returns the revision state after the edit.
 */
export function applyManualModification(current: StartListRevision): LifecycleResult {
  switch (current.status) {
    case 'DRAFT':
      return { ok: true, revision: current };
    case 'VALIDATED':
      return { ok: true, revision: { ...current, status: 'DRAFT' } };
    case 'PUBLISHED':
      return reject(
        'REVISION_IMMUTABLE',
        `Revision ${current.revision} is published; create a new revision to change it.`
      );
    case 'LOCKED':
      return reject(
        'REVISION_LOCKED',
        `Revision ${current.revision} is locked; manual changes are rejected.`
      );
    case 'SUPERSEDED':
      return reject(
        'REVISION_IMMUTABLE',
        `Revision ${current.revision} was superseded by revision ${current.supersededByRevision ?? '?'}.`
      );
  }
}

export function isRevisionImmutable(status: StartListRevisionStatus): boolean {
  return status === 'PUBLISHED' || status === 'LOCKED' || status === 'SUPERSEDED';
}
