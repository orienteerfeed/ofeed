import {
  EVENT_ROLE_PERMISSIONS,
  EVENT_ROLES,
  ORGANIZATION_ROLE_EVENT_PERMISSIONS,
  ORGANIZATION_ROLES,
  type EventPermission,
} from '@repo/event-core';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { Prisma } from '../../generated/prisma/client.js';

type Db = AppPrismaClient | Prisma.TransactionClient;

export interface StaffRecipient {
  userId: number;
  email: string;
  firstname: string;
}

const eventRolesWith = (permission: EventPermission) =>
  EVENT_ROLES.filter((role) => EVENT_ROLE_PERMISSIONS[role].includes(permission));
const organizationRolesWith = (permission: EventPermission) =>
  ORGANIZATION_ROLES.filter((role) =>
    ORGANIZATION_ROLE_EVENT_PERMISSIONS[role].includes(permission),
  );

/**
 * Events on which `userId` currently holds `permission` through a direct event
 * role or an organization role. Platform admins are deliberately excluded:
 * support access never subscribes anyone to organizer notifications.
 */
export function eventPermissionWhere(
  userId: number,
  permission: EventPermission,
): Prisma.EventWhereInput {
  const eventRoles = eventRolesWith(permission);
  const organizationRoles = organizationRolesWith(permission);
  return {
    OR: [
      { members: { some: { userId, roles: { some: { role: { in: [...eventRoles] } } } } } },
      {
        organizerOrganization: {
          // An archived organization grants no roles on its events.
          archivedAt: null,
          members: { some: { userId, roles: { some: { role: { in: [...organizationRoles] } } } } },
        },
      },
    ],
  };
}

/**
 * Active, non-deleted staff who currently hold `permission` on the event. Used
 * for organizer e-mail, in-app notifications and subscriptions so a former
 * owner stops receiving them the moment access is gone (ADR 0034). Entrant
 * confirmations never go through here.
 */
export async function resolveStaffRecipients(
  db: Db,
  eventId: string,
  permission: EventPermission,
): Promise<StaffRecipient[]> {
  const users = await db.user.findMany({
    where: {
      active: true,
      deletedAt: null,
      OR: [
        {
          eventMemberships: {
            some: {
              eventId,
              roles: { some: { role: { in: [...eventRolesWith(permission)] } } },
            },
          },
        },
        {
          organizerMemberships: {
            some: {
              roles: { some: { role: { in: [...organizationRolesWith(permission)] } } },
              organization: { archivedAt: null, events: { some: { id: eventId } } },
            },
          },
        },
      ],
    },
    select: { id: true, email: true, firstname: true },
    orderBy: { id: 'asc' },
  });
  return users.map((user) => ({
    userId: user.id,
    email: user.email,
    firstname: user.firstname,
  }));
}
