import type { Prisma } from '../../generated/prisma/client.js';

export const IOF_COURSE_SOURCE = 'iof';

export class CourseDefinitionError extends Error {
  constructor(
    public readonly status: 404 | 409 | 422,
    message: string,
  ) {
    super(message);
  }
}

export async function lockCourseEvent(tx: Prisma.TransactionClient, eventId: string) {
  const events = await tx.$queryRaw<
    { courseDefinitionSource: string | null; courseDefinitionRevision: number }[]
  >`SELECT courseDefinitionSource, courseDefinitionRevision FROM \`Event\`
     WHERE id = ${eventId} FOR UPDATE`;
  const event = events[0];
  if (!event) throw new CourseDefinitionError(404, 'Event not found.');
  return event;
}

export function checkCourseSource(current: string | null, requested: string) {
  if (current !== null && current !== requested) {
    throw new CourseDefinitionError(
      409,
      'This event already has a different course definition source.',
    );
  }
}
