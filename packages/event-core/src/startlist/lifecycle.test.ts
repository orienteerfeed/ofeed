import { describe, expect, it } from 'vitest';

import {
  applyManualModification,
  canTransition,
  createDraftRevision,
  isRevisionImmutable,
  transition,
  type StartListRevision,
} from './lifecycle.js';
import type { StartListValidation } from './types.js';

const clean: StartListValidation = { violations: [], compliant: true };
const warningsOnly: StartListValidation = {
  violations: [{ code: 'COMPLIANCE_NOT_CLAIMED', strength: 'RECOMMENDATION', message: 'x' }],
  compliant: false,
};
const blocked: StartListValidation = {
  violations: [{ code: 'START_CORRIDOR_COLLISION', strength: 'MANDATORY', message: 'x' }],
  compliant: false,
};

function walk(): StartListRevision {
  let revision = createDraftRevision(3);
  for (const status of ['VALIDATED', 'PUBLISHED', 'LOCKED'] as const) {
    const result = transition(revision, status, { validation: clean });
    if (!result.ok) throw new Error(result.error.message);
    revision = result.revision;
  }
  return revision;
}

describe('start list revision lifecycle', () => {
  it('walks DRAFT → VALIDATED → PUBLISHED → LOCKED → SUPERSEDED', () => {
    const locked = walk();
    expect(locked.status).toBe('LOCKED');
    const superseded = transition(locked, 'SUPERSEDED', { supersededByRevision: 4 });
    expect(superseded).toEqual({
      ok: true,
      revision: { revision: 3, status: 'SUPERSEDED', supersededByRevision: 4 },
    });
  });

  it('allows non-blocking findings when validating and publishing', () => {
    const validated = transition(createDraftRevision(1), 'VALIDATED', { validation: warningsOnly });
    expect(validated.ok).toBe(true);
  });

  it('rejects validation and publication with blocking violations or without validation', () => {
    const draft = createDraftRevision(1);
    expect(canTransition(draft, 'VALIDATED', { validation: blocked })).toMatchObject({
      ok: false,
      error: { code: 'BLOCKING_VIOLATIONS' },
    });
    expect(canTransition(draft, 'VALIDATED')).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_REQUIRED' },
    });
    const validated: StartListRevision = { ...draft, status: 'VALIDATED' };
    expect(canTransition(validated, 'PUBLISHED', { validation: blocked }).ok).toBe(false);
  });

  it('rejects skipping states and leaving SUPERSEDED', () => {
    const draft = createDraftRevision(1);
    expect(canTransition(draft, 'PUBLISHED', { validation: clean })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_TRANSITION' },
    });
    expect(canTransition(walk(), 'DRAFT').ok).toBe(false);
    const superseded: StartListRevision = {
      revision: 1,
      status: 'SUPERSEDED',
      supersededByRevision: 2,
    };
    expect(canTransition(superseded, 'DRAFT').ok).toBe(false);
  });

  it('requires a newer superseding revision', () => {
    const draft = createDraftRevision(5);
    expect(canTransition(draft, 'SUPERSEDED')).toMatchObject({
      ok: false,
      error: { code: 'INVALID_SUPERSEDING_REVISION' },
    });
    expect(canTransition(draft, 'SUPERSEDED', { supersededByRevision: 5 }).ok).toBe(false);
    expect(canTransition(draft, 'SUPERSEDED', { supersededByRevision: 6 }).ok).toBe(true);
  });

  it('treats published and locked revisions as immutable', () => {
    const locked = walk();
    expect(applyManualModification(locked)).toMatchObject({
      ok: false,
      error: { code: 'REVISION_LOCKED' },
    });
    const published: StartListRevision = { ...locked, status: 'PUBLISHED' };
    expect(applyManualModification(published)).toMatchObject({
      ok: false,
      error: { code: 'REVISION_IMMUTABLE' },
    });
    expect(isRevisionImmutable('PUBLISHED')).toBe(true);
    expect(isRevisionImmutable('LOCKED')).toBe(true);
    expect(isRevisionImmutable('DRAFT')).toBe(false);
  });

  it('returns a manually edited VALIDATED revision to DRAFT', () => {
    const validated: StartListRevision = { ...createDraftRevision(1), status: 'VALIDATED' };
    expect(applyManualModification(validated)).toEqual({
      ok: true,
      revision: { revision: 1, status: 'DRAFT', supersededByRevision: null },
    });
    expect(applyManualModification(createDraftRevision(1)).ok).toBe(true);
  });
});
