import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { canAssignOrganizationRole, type OrganizationRole } from '@repo/event-core';
import {
  ARCHIVED_SLUG_MARKER,
  acceptInvitationInputSchema,
  createOrganizerOrganizationInputSchema,
  organizerBankAccountInputSchema,
  organizerInvitationInputSchema,
  setOrganizerMemberRolesInputSchema,
  updateOrganizerOrganizationInputSchema,
} from '@repo/shared';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { ConflictError, ValidationError } from '../../exceptions/index.js';
import { AuthzError, type AuthzAuthContext } from '../../utils/authz.js';
import { fetchAresOrganizer } from '../event/organizer-ares.service.js';
import { requireOrganizationPermission, requireUserId } from './access.service.js';
import { bumpOrganizationEventEpochs, revokeOrganizationEventGrants } from './ownership.js';
import { writeAudit } from './audit.js';
import { tryVerifyClub } from './czech-club.service.js';

type Tx = Prisma.TransactionClient;

/** Reads after the organization lock must see rows committed while waiting for it. */
const FRESH_READS = { isolationLevel: 'ReadCommitted' } as const;

export const INVITATION_TTL_MS = 14 * 24 * 60 * 60 * 1000;

function parse<T extends z.ZodType>(schema: T, input: unknown, label: string): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const detail = result.error.issues
    .map((issue) => `${issue.path.map(String).join('.') || label}: ${issue.message}`)
    .join('; ');
  throw new ValidationError(`Invalid ${label}: ${detail}`);
}

export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function jsonOrNull(value: unknown): Prisma.InputJsonValue | undefined {
  return value === null || value === undefined ? undefined : (value as Prisma.InputJsonValue);
}

/** Locks the organization row so membership changes serialize (last-owner protection). */
async function lockOrganization(tx: Tx, organizationId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM OrganizerOrganization WHERE id = ${organizationId} FOR UPDATE`;
}

async function countOwners(tx: Tx, organizationId: string): Promise<number> {
  return tx.organizerMemberRole.count({
    where: { role: 'OWNER', member: { organizationId } },
  });
}

export async function createOrganizerOrganization(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
) {
  const userId = requireUserId(auth);
  const data = parse(createOrganizerOrganizationInputSchema, input, 'organization');
  const existing = await db.organizerOrganization.findUnique({
    where: { slug: data.slug },
    select: { id: true },
  });
  if (existing) throw new ConflictError('This organization address is already taken.');

  const created = await db.$transaction(async (tx) => {
    const organization = await tx.organizerOrganization.create({
      data: {
        slug: data.slug,
        kind: data.kind,
        displayName: data.displayName,
        legalName: data.legalName ?? null,
        companyId: data.companyId ?? null,
        taxId: data.taxId ?? null,
        legalForm: data.legalForm ?? null,
        registeredAddress: jsonOrNull(data.registeredAddress),
        billingAddress: jsonOrNull(data.billingAddress),
        countryCode: data.countryCode ?? null,
        email: data.email ?? null,
        phone: data.phone ?? null,
        website: data.website ?? null,
        defaultLanguage: data.defaultLanguage,
        defaultCurrency: data.defaultCurrency,
        createdById: userId,
        members: { create: { userId, roles: { create: [{ role: 'OWNER' }] } } },
      },
    });
    await writeAudit(tx, {
      actorId: userId,
      organizationId: organization.id,
      action: 'organization.create',
      targetType: 'organization',
      targetId: organization.id,
    });
    return organization;
  });
  // Outside the transaction: a registry outage must not block creation.
  const organization = (await tryVerifyClub(db, userId, created)) ?? created;
  return { ...organization, myRoles: ['OWNER' as const] };
}

export async function listMyOrganizerOrganizations(db: AppPrismaClient, auth: AuthzAuthContext) {
  const userId = requireUserId(auth);
  const memberships = await db.organizerMember.findMany({
    where: { userId, organization: { archivedAt: null } },
    select: {
      roles: { select: { role: true } },
      organization: true,
    },
    orderBy: { organization: { displayName: 'asc' } },
    take: 200,
  });
  return memberships.map((membership) => ({
    ...membership.organization,
    myRoles: membership.roles.map((role) => role.role),
  }));
}

export async function getOrganizerOrganization(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  organizationId: string,
) {
  const access = await requireOrganizationPermission(db, auth, organizationId, 'organization.read');
  const organization = await db.organizerOrganization.findUniqueOrThrow({
    where: { id: organizationId },
  });
  return { ...organization, myRoles: [...access.roles] };
}

export async function updateOrganizerOrganization(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
) {
  const data = parse(updateOrganizerOrganizationInputSchema, input, 'organization');
  const access = await requireOrganizationPermission(
    db,
    auth,
    data.organizationId,
    'organization.update',
  );
  const { organizationId, registeredAddress, billingAddress, ...fields } = data;
  const changed = Object.keys(data).filter((key) => key !== 'organizationId');
  const updated = await db.$transaction(async (tx) => {
    const touchesRegistryFields = ['legalName', 'companyId', 'taxId', 'registeredAddress'].some(
      (key) => changed.includes(key),
    );
    const current = await tx.organizerOrganization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { companyId: true, kind: true },
    });
    // The club badge depends on IČO and kind; unchanged values keep it.
    const removesClubVerification =
      (fields.companyId !== undefined && fields.companyId !== current.companyId) ||
      (fields.kind !== undefined && fields.kind !== current.kind);
    const organization = await tx.organizerOrganization.update({
      where: { id: organizationId },
      data: {
        ...fields,
        ...(registeredAddress === undefined
          ? {}
          : { registeredAddress: registeredAddress ?? undefined }),
        ...(billingAddress === undefined ? {} : { billingAddress: billingAddress ?? undefined }),
        // Manual corrections remove the registry verification until confirmed again.
        ...(touchesRegistryFields ? { registryVerifiedAt: null } : {}),
        ...(removesClubVerification
          ? { clubRegistry: null, clubAbbr: null, clubVerifiedAt: null, clubVerifiedById: null }
          : {}),
      },
    });
    await writeAudit(tx, {
      actorId: access.userId,
      organizationId,
      action: 'organization.update',
      targetType: 'organization',
      targetId: organizationId,
      details: { fields: changed },
    });
    return organization;
  });
  return { ...updated, myRoles: [...access.roles] };
}

const SLUG_MAX_LENGTH = 64;

/**
 * Frees the slug for reuse. The full id keeps the archived value unique; the
 * `-archived-` pattern is rejected for new slugs by the shared schema.
 */
export function archivedSlug(slug: string, organizationId: string): string {
  const suffix = `${ARCHIVED_SLUG_MARKER}${organizationId}`;
  return `${slug.slice(0, SLUG_MAX_LENGTH - suffix.length)}${suffix}`;
}

/**
 * Archives an organization (owner only). Events, results and payments stay;
 * the slug and the ČSOS club binding are released so the organization can be
 * created and verified again. Integrations are removed; members lose access
 * through the archived flag and their rows are kept for audit.
 */
export async function archiveOrganizerOrganization(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  organizationId: string,
) {
  const access = await requireOrganizationPermission(
    db,
    auth,
    organizationId,
    'organization.delete',
  );
  return db.$transaction(async (tx) => {
    await lockOrganization(tx, organizationId);
    // The role may have changed while waiting for the lock.
    await requireOrganizationPermission(tx, auth, organizationId, 'organization.delete');
    const current = await tx.organizerOrganization.findUnique({
      where: { id: organizationId },
      select: { slug: true, archivedAt: true, clubAbbr: true },
    });
    if (!current || current.archivedAt) throw new AuthzError('Organization not found', 404);
    // Without an archived organization's roles, such events would have no manager.
    const unmanaged = await tx.event.count({
      where: {
        organizerOrganizationId: organizationId,
        members: { none: { roles: { some: { role: 'OWNER' } } } },
      },
    });
    if (unmanaged > 0) {
      throw new ConflictError(
        `${unmanaged} event(s) have no event owner. Assign an owner to each event before archiving.`,
      );
    }
    const integrations = await tx.organizerIntegration.deleteMany({ where: { organizationId } });
    await tx.organizerInvitation.updateMany({
      where: { organizationId, status: 'PENDING' },
      data: { status: 'REVOKED' },
    });
    // Organization roles stop applying on its events: end offline authority derived from them.
    const eventsFenced = await bumpOrganizationEventEpochs(tx, organizationId);
    await tx.organizerOrganization.update({
      where: { id: organizationId },
      data: {
        archivedAt: new Date(),
        slug: archivedSlug(current.slug, organizationId),
        clubRegistry: null,
        clubAbbr: null,
        clubVerifiedAt: null,
        clubVerifiedById: null,
      },
    });
    await writeAudit(tx, {
      actorId: access.userId,
      organizationId,
      action: 'organization.archive',
      targetType: 'organization',
      targetId: organizationId,
      details: {
        releasedClub: current.clubAbbr !== null,
        integrationsRemoved: integrations.count,
        eventsFenced,
      },
    });
    return true;
  }, FRESH_READS);
}

/** Returns the ARES record for preview only; nothing is stored. */
export async function previewOrganizationRegistry(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  organizationId: string,
  companyId: string,
) {
  await requireOrganizationPermission(db, auth, organizationId, 'organization.update');
  return fetchAresOrganizer(companyId.trim());
}

/**
 * Explicit confirmation of registry data: fetched again server-side so the
 * client cannot inject "verified" values. ARES provides no bank accounts.
 */
export async function confirmOrganizationRegistry(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  organizationId: string,
  companyId: string,
) {
  const access = await requireOrganizationPermission(
    db,
    auth,
    organizationId,
    'organization.update',
  );
  const record = await fetchAresOrganizer(companyId.trim());
  if (!record) throw new ValidationError('The company ID was not found in ARES.');
  const confirmed = await db.$transaction(async (tx) => {
    const current = await tx.organizerOrganization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { companyId: true },
    });
    const organization = await tx.organizerOrganization.update({
      where: { id: organizationId },
      data: {
        legalName: record.name,
        companyId: record.companyId,
        ...(current.companyId === record.companyId
          ? {}
          : { clubRegistry: null, clubAbbr: null, clubVerifiedAt: null, clubVerifiedById: null }),
        taxId: record.vatId ?? null,
        registeredAddress: {
          street: record.street,
          city: record.city,
          postalCode: record.postalCode,
          countryCode: 'CZ',
        },
        countryCode: 'CZ',
        registrySource: 'ARES',
        registryVerifiedAt: new Date(),
        registrySnapshot: record as unknown as Prisma.InputJsonValue,
      },
    });
    await writeAudit(tx, {
      actorId: access.userId,
      organizationId,
      action: 'organization.registry.confirm',
      targetType: 'organization',
      targetId: organizationId,
      details: { source: 'ARES' },
    });
    return organization;
  });
  return { ...confirmed, myRoles: [...access.roles] };
}

export async function listOrganizerMembers(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  organizationId: string,
) {
  await requireOrganizationPermission(db, auth, organizationId, 'organization.members.read');
  const members = await db.organizerMember.findMany({
    where: { organizationId },
    select: {
      userId: true,
      createdAt: true,
      roles: { select: { role: true } },
      user: { select: { firstname: true, lastname: true, email: true } },
    },
    orderBy: { createdAt: 'asc' },
    take: 500,
  });
  return members.map((member) => ({
    userId: member.userId,
    firstname: member.user.firstname,
    lastname: member.user.lastname,
    email: member.user.email,
    roles: member.roles.map((role) => role.role),
    createdAt: member.createdAt,
  }));
}

export async function setOrganizerMemberRoles(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
) {
  const data = parse(setOrganizerMemberRolesInputSchema, input, 'member roles');
  const access = await requireOrganizationPermission(
    db,
    auth,
    data.organizationId,
    'organization.members.manage',
  );
  const roles = [...new Set(data.roles)] as OrganizationRole[];
  for (const role of roles) {
    if (!canAssignOrganizationRole(access.subject, data.organizationId, role).allowed) {
      throw new AuthzError(`You cannot assign the ${role} role`, 403);
    }
  }
  return db.$transaction(async (tx) => {
    await lockOrganization(tx, data.organizationId);
    const member = await tx.organizerMember.findUnique({
      where: {
        organizationId_userId: { organizationId: data.organizationId, userId: data.userId },
      },
      select: { id: true, roles: { select: { role: true } } },
    });
    if (!member) throw new AuthzError('Member not found', 404);
    const wasOwner = member.roles.some((role) => role.role === 'OWNER');
    if (wasOwner && !roles.includes('OWNER')) {
      if (!access.roles.includes('OWNER')) {
        throw new AuthzError('Only owners can change another owner', 403);
      }
      if ((await countOwners(tx, data.organizationId)) <= 1) {
        throw new ConflictError('An organization must keep at least one owner.');
      }
    }
    await tx.organizerMemberRole.deleteMany({ where: { memberId: member.id } });
    await tx.organizerMemberRole.createMany({
      data: roles.map((role) => ({ memberId: member.id, role })),
    });
    await revokeOrganizationEventGrants(tx, data.organizationId, data.userId);
    await writeAudit(tx, {
      actorId: access.userId,
      organizationId: data.organizationId,
      action: 'organization.member.roles',
      targetType: 'user',
      targetId: String(data.userId),
      details: { from: member.roles.map((role) => role.role), to: roles },
    });
    return { userId: data.userId, roles };
  });
}

export async function removeOrganizerMember(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  organizationId: string,
  userId: number,
) {
  const actorId = requireUserId(auth);
  // Members may always leave; removing others requires member management.
  const access =
    actorId === userId
      ? await requireOrganizationPermission(db, auth, organizationId, 'organization.read')
      : await requireOrganizationPermission(
          db,
          auth,
          organizationId,
          'organization.members.manage',
        );
  return db.$transaction(async (tx) => {
    await lockOrganization(tx, organizationId);
    const member = await tx.organizerMember.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      select: { id: true, roles: { select: { role: true } } },
    });
    if (!member) throw new AuthzError('Member not found', 404);
    if (member.roles.some((role) => role.role === 'OWNER')) {
      if (actorId !== userId && !access.roles.includes('OWNER')) {
        throw new AuthzError('Only owners can remove another owner', 403);
      }
      if ((await countOwners(tx, organizationId)) <= 1) {
        throw new ConflictError('Transfer ownership before the last owner leaves.');
      }
    }
    await tx.organizerMember.delete({ where: { id: member.id } });
    await revokeOrganizationEventGrants(tx, organizationId, userId);
    await writeAudit(tx, {
      actorId,
      organizationId,
      action: 'organization.member.remove',
      targetType: 'user',
      targetId: String(userId),
    });
    return true;
  });
}

export async function createOrganizerInvitation(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
  nowMs: number = Date.now(),
) {
  const data = parse(organizerInvitationInputSchema, input, 'invitation');
  const access = await requireOrganizationPermission(
    db,
    auth,
    data.organizationId,
    'organization.members.manage',
  );
  const roles = [...new Set(data.roles)] as OrganizationRole[];
  for (const role of roles) {
    if (!canAssignOrganizationRole(access.subject, data.organizationId, role).allowed) {
      throw new AuthzError(`You cannot invite with the ${role} role`, 403);
    }
  }
  const token = randomBytes(32).toString('base64url');
  const invitation = await db.$transaction(async (tx) => {
    const created = await tx.organizerInvitation.create({
      data: {
        organizationId: data.organizationId,
        email: data.email,
        roles,
        tokenHash: hashInvitationToken(token),
        expiresAt: new Date(nowMs + INVITATION_TTL_MS),
        invitedById: access.userId,
      },
    });
    await writeAudit(tx, {
      actorId: access.userId,
      organizationId: data.organizationId,
      action: 'organization.invitation.create',
      targetType: 'invitation',
      targetId: created.id,
      details: { roles },
    });
    return created;
  });
  // The plain token is returned once to the inviter; only its hash is stored.
  return {
    id: invitation.id,
    email: invitation.email,
    roles,
    expiresAt: invitation.expiresAt,
    token,
  };
}

export async function acceptOrganizerInvitation(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
  nowMs: number = Date.now(),
) {
  const userId = requireUserId(auth);
  const { token } = parse(acceptInvitationInputSchema, input, 'invitation token');
  return db.$transaction(async (tx) => {
    const invitation = await tx.organizerInvitation.findUnique({
      where: { tokenHash: hashInvitationToken(token) },
    });
    if (!invitation || invitation.status !== 'PENDING') {
      throw new AuthzError('Invitation not found or no longer valid', 404);
    }
    if (invitation.expiresAt.getTime() <= nowMs) {
      throw new AuthzError('Invitation has expired', 410);
    }
    const user = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (!user || user.email.toLowerCase() !== invitation.email.toLowerCase()) {
      throw new AuthzError('This invitation was sent to a different email address', 403);
    }
    await lockOrganization(tx, invitation.organizationId);
    // Re-read under the lock: an archive may have revoked it in the meantime.
    const locked = await tx.organizerInvitation.findUnique({
      where: { id: invitation.id },
      select: { status: true, organization: { select: { archivedAt: true } } },
    });
    if (!locked || locked.status !== 'PENDING' || locked.organization.archivedAt) {
      throw new AuthzError('Invitation not found or no longer valid', 404);
    }
    const roles = (Array.isArray(invitation.roles) ? invitation.roles : []).filter(
      (role): role is OrganizationRole => typeof role === 'string',
    );
    const member = await tx.organizerMember.upsert({
      where: { organizationId_userId: { organizationId: invitation.organizationId, userId } },
      create: { organizationId: invitation.organizationId, userId },
      update: {},
      select: { id: true },
    });
    await tx.organizerMemberRole.createMany({
      data: roles.map((role) => ({ memberId: member.id, role })),
      skipDuplicates: true,
    });
    await tx.organizerInvitation.update({
      where: { id: invitation.id },
      data: { status: 'ACCEPTED', acceptedById: userId },
    });
    await writeAudit(tx, {
      actorId: userId,
      organizationId: invitation.organizationId,
      action: 'organization.invitation.accept',
      targetType: 'invitation',
      targetId: invitation.id,
      details: { roles },
    });
    return { organizationId: invitation.organizationId, roles };
  }, FRESH_READS);
}

export async function listOrganizerBankAccounts(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  organizationId: string,
) {
  await requireOrganizationPermission(db, auth, organizationId, 'organization.finance.read');
  return db.organizerBankAccount.findMany({
    where: { organizationId, archivedAt: null },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    take: 50,
  });
}

export async function addOrganizerBankAccount(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
) {
  const data = parse(organizerBankAccountInputSchema, input, 'bank account');
  const access = await requireOrganizationPermission(
    db,
    auth,
    data.organizationId,
    'organization.finance.manage',
  );
  return db.$transaction(async (tx) => {
    if (data.isDefault) {
      await tx.organizerBankAccount.updateMany({
        where: { organizationId: data.organizationId, isDefault: true },
        data: { isDefault: false },
      });
    }
    const account = await tx.organizerBankAccount.create({
      data: {
        organizationId: data.organizationId,
        label: data.label,
        iban: data.account,
        bic: data.bic ?? null,
        accountName: data.accountName ?? null,
        currency: data.currency,
        isDefault: data.isDefault,
      },
    });
    await writeAudit(tx, {
      actorId: access.userId,
      organizationId: data.organizationId,
      action: 'organization.bankAccount.add',
      targetType: 'bankAccount',
      targetId: account.id,
    });
    return account;
  });
}

export async function archiveOrganizerBankAccount(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  organizationId: string,
  accountId: string,
) {
  const access = await requireOrganizationPermission(
    db,
    auth,
    organizationId,
    'organization.finance.manage',
  );
  return db.$transaction(async (tx) => {
    const result = await tx.organizerBankAccount.updateMany({
      where: { id: accountId, organizationId, archivedAt: null },
      data: { archivedAt: new Date(), isDefault: false },
    });
    if (result.count === 0) throw new AuthzError('Bank account not found', 404);
    await writeAudit(tx, {
      actorId: access.userId,
      organizationId,
      action: 'organization.bankAccount.archive',
      targetType: 'bankAccount',
      targetId: accountId,
    });
    return true;
  });
}
