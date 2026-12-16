import { ConflictError } from '../../exceptions/index.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { parseRevisionContent } from './start-list.model.js';

/**
 * Refuses a changed start time of a competitor who stays in a class of the
 * locked start list (ADR 0025). Call under the event lock.
 */
export async function assertStartTimeUnlocked(
  tx: Prisma.TransactionClient,
  eventId: string,
  classId: number,
): Promise<void> {
  const locked = await tx.startListRevision.findFirst({
    where: { eventId, status: 'LOCKED' },
    select: {
      revision: true,
      generation: true,
      assignments: true,
      vacancies: true,
      validation: true,
    },
  });
  if (!locked) return;
  const { config } = parseRevisionContent(locked).generation;
  if (!config.classes.some((item) => item.classId === String(classId))) return;
  throw new ConflictError(
    `The start list is locked (revision ${locked.revision}); start times cannot be changed. ` +
      'Publish a new start list revision to change them.',
    'START_LIST_LOCKED',
  );
}
