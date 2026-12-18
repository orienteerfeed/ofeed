import type { AppPrismaClient } from '../../db/prisma-client.js';
import { ConflictError, NotFoundError } from '../../exceptions/index.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { GraphQLAuthContext } from '../../graphql/context.types.js';
import { requireEventOwnerOrAdmin } from '../../utils/authz.js';
import type { ChangelogByEventInput, MarkChangelogProcessedInput } from './changelog.schema.js';

export async function findChangelogByEvent(
  prisma: AppPrismaClient,
  auth: GraphQLAuthContext,
  input: ChangelogByEventInput,
) {
  const { eventId, origin, classId, since } = input;

  await requireEventOwnerOrAdmin(prisma, auth, eventId);

  const filters: Prisma.ProtocolWhereInput = { eventId };

  if (since) {
    filters.createdAt = { gte: new Date(since) };
  }

  if (origin) {
    filters.origin = origin as Prisma.ProtocolWhereInput['origin'];
  }

  if (classId) {
    filters.competitor = { classId: Number(classId) };
  }

  return prisma.protocol.findMany({
    where: filters,
    orderBy: [{ createdAt: 'asc' }],
    include: {
      competitor: true,
      event: true,
      author: { select: { firstname: true, lastname: true } },
      processedByUser: { select: { id: true, firstname: true, lastname: true } },
    },
  });
}

const processingSelect = {
  id: true,
  processed: true,
  processedAt: true,
  processedByType: true,
  processedBySource: true,
  processedByUser: { select: { id: true, firstname: true, lastname: true } },
} satisfies Prisma.ProtocolSelect;

export const OFEED_UI_PROCESSING_SOURCE = 'ofeed-ui';

type ChangelogTransition =
  | { processed: false }
  | ({
      processed: true;
      processedBySource: string;
    } & (
      | { processedByType: 'USER'; processedByUserId: number }
      | { processedByType: 'INTEGRATION' | 'SYSTEM'; processedByUserId: null }
    ));

// Callers must authorize access to eventId before invoking the transition.
export async function setChangelogProcessing(
  prisma: AppPrismaClient,
  eventId: string,
  protocolId: number,
  next: ChangelogTransition,
) {
  const where = { id: protocolId, eventId };
  const lookup = async () => {
    const protocol = await prisma.protocol.findFirst({ where, select: processingSelect });
    if (!protocol) throw new NotFoundError('Protocol entry not found');
    return protocol;
  };

  const protocol = await lookup();
  if (protocol.processed === next.processed) return protocol;

  const revertible = {
    processedByType: 'USER',
    processedBySource: OFEED_UI_PROCESSING_SOURCE,
  } as const;

  const assertRevertible = (entry: typeof protocol) => {
    if (
      entry.processed &&
      (entry.processedByType !== revertible.processedByType ||
        entry.processedBySource !== revertible.processedBySource)
    ) {
      throw new ConflictError(
        'Only protocol entries processed by a user in OFeed UI can be reverted',
      );
    }
  };

  if (!next.processed) assertRevertible(protocol);

  await prisma.protocol.updateMany({
    where: next.processed
      ? { ...where, processed: false }
      : { ...where, processed: true, ...revertible },
    data: next.processed
      ? { ...next, processedAt: new Date() }
      : {
          processed: false,
          processedAt: null,
          processedByType: null,
          processedByUserId: null,
          processedBySource: null,
        },
  });

  const updated = await lookup();
  if (!next.processed) assertRevertible(updated);
  return updated;
}

export async function markChangelogProcessed(
  prisma: AppPrismaClient,
  auth: GraphQLAuthContext,
  input: MarkChangelogProcessedInput,
) {
  await requireEventOwnerOrAdmin(prisma, auth, input.eventId);

  return setChangelogProcessing(prisma, input.eventId, input.protocolId, {
    processed: true,
    processedByType: input.processedByType,
    processedBySource: input.processedBySource,
    processedByUserId: null,
  });
}
