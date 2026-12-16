import { createHash } from 'node:crypto';

import { bufferXmlChunks, serializeXmlDocument } from '@repo/event-core';

import { computeSplitPublicationStatus } from '../event/split-publication.service.js';
import {
  buildIofExportDocument,
  type IofExportSnapshot,
} from '../iof-export/iof-export.service.js';
import type { LiveResultsDocument } from './oresults.client.js';

/** `createTime` of hashed documents: the hash may change only with the content. */
const HASH_TIME = new Date(0);

/**
 * What OFeed shows to the public at `now`: splits of a class whose splits are
 * not published yet are left out, radio controls stay (they are always
 * public). Licence and ranking points are not needed by the other service.
 */
export function publicSnapshot(snapshot: IofExportSnapshot, now: Date): IofExportSnapshot {
  const radios = new Set(
    snapshot.controls.filter((control) => control.radio).map((control) => control.code),
  );
  const lastStarts = new Map<number, Date>();
  for (const { classId, startTime } of snapshot.competitors) {
    const last = lastStarts.get(classId);
    if (startTime && (!last || startTime > last)) lastStarts.set(classId, startTime);
  }
  const { splitPublicationMode: mode, splitPublicationAt } = snapshot.event;
  const published = new Map(
    snapshot.classes.map(({ id }) => [
      id,
      computeSplitPublicationStatus({
        mode,
        publishAt: mode === 'LAST_START' ? (lastStarts.get(id) ?? null) : splitPublicationAt,
        now,
      }).isPublished,
    ]),
  );
  return {
    ...snapshot,
    competitors: snapshot.competitors.map((competitor) => ({
      ...competitor,
      license: null,
      rankingPoints: null,
      splits: published.get(competitor.classId)
        ? competitor.splits
        : competitor.splits.filter((split) => radios.has(String(split.controlCode))),
    })),
  };
}

/** A start list is worth sending once somebody has a start time (not before the draw). */
export const hasStartList = (snapshot: IofExportSnapshot): boolean =>
  snapshot.competitors.some((competitor) => competitor.startTime !== null);

const WITHOUT_RESULT: ReadonlySet<string> = new Set(['Inactive', 'Active']);

export const hasResults = (snapshot: IofExportSnapshot): boolean =>
  snapshot.competitors.some(
    (competitor) =>
      !WITHOUT_RESULT.has(competitor.status) ||
      competitor.finishTime !== null ||
      competitor.splits.length > 0,
  );

export const documentChunks = (
  document: LiveResultsDocument,
  snapshot: IofExportSnapshot,
  now: Date,
): Iterable<string> =>
  bufferXmlChunks(serializeXmlDocument(buildIofExportDocument(document, snapshot, now)));

export function documentHash(document: LiveResultsDocument, snapshot: IofExportSnapshot): string {
  const hash = createHash('sha256');
  for (const chunk of documentChunks(document, snapshot, HASH_TIME)) hash.update(chunk);
  return hash.digest('hex');
}
