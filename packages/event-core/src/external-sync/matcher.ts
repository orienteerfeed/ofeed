/**
 * First-link matching for external synchronization (ADR 0021, ADR 0022).
 *
 * The planner matches records by external id only. When a provider record has
 * no identity link yet, a local record for the same person may still exist
 * (entered in OFeed, imported earlier). Creating it again would duplicate the
 * competitor, so the caller links such records first.
 *
 * Rules, strongest first:
 * 1. REGISTRATION: the same registration number (e.g. ABC1234, compared
 *    case-insensitively), the id ORIS and QuickEvent share.
 * 2. NAME: the same family and given name in the same class, when at least
 *    one side has no registration number (two different registrations mean
 *    two different people).
 *
 * A match must be unique on both sides. When a rule finds several local
 * candidates, or several provider records claim one local record, the
 * provider record is reported as ambiguous and must not be created, because
 * any choice could merge two people or duplicate one.
 *
 * Pure: no I/O, deterministic order.
 */

export type RecordMatchMethod = 'REGISTRATION' | 'NAME';

export interface MatchSubject {
  externalId: string;
  registration: string | null;
  firstname: string;
  lastname: string;
  /** Local scope the record belongs to, e.g. the class id; null when unknown. */
  scope: string | null;
}

export interface MatchCandidate<Id> {
  localId: Id;
  registration: string | null;
  firstname: string;
  lastname: string;
  scope: string | null;
}

export interface RecordMatch<Id> {
  externalId: string;
  localId: Id;
  matchedBy: RecordMatchMethod;
}

export interface AmbiguousRecordMatch<Id> {
  externalId: string;
  matchedBy: RecordMatchMethod;
  /** Local records the provider record could belong to, in input order. */
  candidates: Id[];
}

export interface RecordMatchResult<Id> {
  matches: RecordMatch<Id>[];
  ambiguous: AmbiguousRecordMatch<Id>[];
}

export function normalizeRegistration(value: string | null | undefined): string | null {
  const normalized = (value ?? '').trim().toUpperCase();
  return normalized === '' ? null : normalized;
}

export function normalizePersonName(firstname: string, lastname: string): string | null {
  const part = (value: string) =>
    value.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('cs');
  const family = part(lastname);
  const given = part(firstname);
  return family === '' || given === '' ? null : `${family}\u0000${given}`;
}

interface Rule<Id> {
  method: RecordMatchMethod;
  subjectKey: (subject: MatchSubject) => string | null;
  candidateKey: (candidate: MatchCandidate<Id>) => string | null;
  /** Extra check on a pair the keys already matched. */
  compatible: (subject: MatchSubject, candidate: MatchCandidate<Id>) => boolean;
}

function rules<Id>(): Rule<Id>[] {
  return [
    {
      method: 'REGISTRATION',
      subjectKey: subject => normalizeRegistration(subject.registration),
      candidateKey: candidate => normalizeRegistration(candidate.registration),
      compatible: () => true,
    },
    {
      method: 'NAME',
      subjectKey: subject =>
        subject.scope === null
          ? null
          : keyIn(subject.scope, normalizePersonName(subject.firstname, subject.lastname)),
      candidateKey: candidate =>
        candidate.scope === null
          ? null
          : keyIn(candidate.scope, normalizePersonName(candidate.firstname, candidate.lastname)),
      compatible: (subject, candidate) => {
        const a = normalizeRegistration(subject.registration);
        const b = normalizeRegistration(candidate.registration);
        return a === null || b === null || a === b;
      },
    },
  ];
}

function keyIn(scope: string, name: string | null): string | null {
  return name === null ? null : `${scope}\u0001${name}`;
}

export function matchUnlinkedRecords<Id>(
  subjects: readonly MatchSubject[],
  candidates: readonly MatchCandidate<Id>[]
): RecordMatchResult<Id> {
  const matches: RecordMatch<Id>[] = [];
  const ambiguous: AmbiguousRecordMatch<Id>[] = [];
  const settled = new Set<string>();
  const taken = new Set<number>();

  for (const rule of rules<Id>()) {
    const byKey = new Map<string, number[]>();
    candidates.forEach((candidate, index) => {
      if (taken.has(index)) return;
      const key = rule.candidateKey(candidate);
      if (key === null) return;
      byKey.set(key, [...(byKey.get(key) ?? []), index]);
    });

    // Which provider records claim each local record under this rule.
    const claims = new Map<number, string[]>();
    const proposals: { subject: MatchSubject; indexes: number[] }[] = [];
    for (const subject of subjects) {
      if (settled.has(subject.externalId)) continue;
      const key = rule.subjectKey(subject);
      if (key === null) continue;
      const indexes = (byKey.get(key) ?? []).filter(index =>
        rule.compatible(subject, candidates[index]!)
      );
      if (indexes.length === 0) continue;
      proposals.push({ subject, indexes });
      for (const index of indexes) {
        claims.set(index, [...(claims.get(index) ?? []), subject.externalId]);
      }
    }

    for (const { subject, indexes } of proposals) {
      settled.add(subject.externalId);
      const index = indexes[0]!;
      if (indexes.length === 1 && claims.get(index)?.length === 1) {
        taken.add(index);
        matches.push({
          externalId: subject.externalId,
          localId: candidates[index]!.localId,
          matchedBy: rule.method,
        });
      } else {
        ambiguous.push({
          externalId: subject.externalId,
          matchedBy: rule.method,
          candidates: indexes.map(item => candidates[item]!.localId),
        });
      }
    }
    // Local records two provider records fought over stay unmatched for
    // the weaker rules as well.
    for (const [index, claimants] of claims) {
      if (claimants.length > 1) taken.add(index);
    }
  }

  return { matches, ambiguous };
}
