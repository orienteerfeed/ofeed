import { z } from 'zod';
import { clubAbbrFromRegistration, csosClubAbbrSchema } from '@repo/shared';
import env from '../../config/env.js';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import { ConflictError, ValidationError } from '../../exceptions/index.js';
import { Prisma, type OrganizerOrganization } from '../../generated/prisma/client.js';
import { logger } from '../../lib/logging.js';
import type { AuthzAuthContext } from '../../utils/authz.js';
import { fetchAresBusiness } from '../event/organizer-ares.service.js';
import { requireOrganizationPermission, requireUserId } from './access.service.js';
import { writeAudit } from './audit.js';

// Organization creation waits for the badge check, so keep the deadline short.
const ORIS_TIMEOUT_MS = 5_000;
const CLUB_REGISTRY = 'CSOS';

export interface OrganizationPrefill {
  abbr: string | null;
  displayName: string | null;
  legalName: string | null;
  legalForm: string | null;
  companyId: string | null;
  taxId: string | null;
  street: string | null;
  city: string | null;
  postalCode: string | null;
  countryCode: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
}

const text = z
  .string()
  .nullish()
  .transform((value) => value?.trim() || null);

// Only club fields are listed: Zod drops the contact person, leader, section
// contacts and bank account that `getClub` also returns.
const orisClubSchema = z.object({
  Abbr: csosClubAbbrSchema,
  Name: text,
  Country: text,
  OfficialName: text,
  OfficialStreet: text,
  OfficialZIP: text,
  OfficialCity: text,
  OfficialRegNum: text,
  WWW: text,
  Email: text,
  Phone: text,
});

export async function fetchOrisClub(abbr: string): Promise<OrganizationPrefill | null> {
  const url = new URL(env.ORIS_API_BASE_URL);
  url.searchParams.set('format', 'json');
  url.searchParams.set('method', 'getClub');
  url.searchParams.set('id', csosClubAbbrSchema.parse(abbr));
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(ORIS_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`ORIS getClub failed with status ${response.status}.`);
  const payload = z.object({ Status: z.string(), Data: z.unknown() }).parse(await response.json());
  if (payload.Status !== 'OK') return null;
  const club = orisClubSchema.parse(payload.Data);
  return {
    abbr: club.Abbr,
    displayName: club.Name,
    legalName: club.OfficialName,
    legalForm: null,
    companyId: club.OfficialRegNum,
    taxId: null,
    street: club.OfficialStreet,
    city: club.OfficialCity,
    postalCode: club.OfficialZIP,
    countryCode: /^[A-Z]{2}$/.test(club.Country ?? '') ? club.Country : null,
    email: club.Email,
    phone: club.Phone,
    website: club.WWW,
  };
}

/** Club abbreviations of the user's ORIS registrations (this or last year). */
async function findUserClubAbbrs(db: AppPrismaClient, userId: number): Promise<string[]> {
  const identity = await db.userIdentity.findUnique({
    where: { userId_provider: { userId, provider: 'ORIS' } },
    select: { providerUserId: true },
  });
  if (!identity) return [];
  const year = new Date().getUTCFullYear();
  const rows = await db.registration.findMany({
    where: {
      source: 'ORIS',
      externalId: identity.providerUserId,
      year: { in: [year, year - 1] },
    },
    select: { registration: true, year: true },
    orderBy: [{ year: 'desc' }, { sport: 'asc' }],
    take: 20,
  });
  let latest = rows.filter((row) => row.year === year);
  if (latest.length === 0) {
    // Last year counts only until the new year is synchronized for anyone;
    // afterwards a user without a registration has left the club.
    const synchronized = await db.registration.findFirst({
      where: { source: 'ORIS', year },
      select: { id: true },
    });
    if (!synchronized) latest = rows;
  }
  const abbrs = latest.map((row) => clubAbbrFromRegistration(row.registration));
  return [...new Set(abbrs.filter((abbr) => abbr !== null))];
}

const fromAres = (record: NonNullable<Awaited<ReturnType<typeof fetchAresBusiness>>>) => ({
  legalName: record.name,
  legalForm: record.legalForm,
  companyId: record.companyId,
  taxId: record.vatId || null,
  street: record.street || null,
  city: record.city || null,
  postalCode: record.postalCode || null,
  countryCode: record.country === 'CZ' ? 'CZ' : null,
});

export async function lookupBusinessRegistry(
  auth: AuthzAuthContext,
  companyId: string,
): Promise<OrganizationPrefill | null> {
  requireUserId(auth);
  const record = await fetchAresBusiness(companyId.trim());
  if (!record) return null;
  return {
    abbr: null,
    displayName: record.name,
    email: null,
    phone: null,
    website: null,
    ...fromAres(record),
  };
}

export async function getMyCzechClubPrefill(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
): Promise<OrganizationPrefill | null> {
  const [abbr] = await findUserClubAbbrs(db, requireUserId(auth));
  if (!abbr) return null;
  const club = await fetchOrisClub(abbr);
  if (!club?.companyId || !/^\d{8}$/.test(club.companyId)) return club;
  try {
    const record = await fetchAresBusiness(club.companyId);
    return record ? { ...club, ...fromAres(record) } : club;
  } catch (error: unknown) {
    logger.warn('ARES lookup failed, prefilling from ORIS only', { abbr, error: String(error) });
    return club;
  }
}

/** The user's club whose ORIS company ID equals the organization's, if any. */
async function findMatchingClub(
  db: AppPrismaClient,
  userId: number,
  organization: Pick<OrganizerOrganization, 'kind' | 'companyId'>,
): Promise<string | null> {
  const companyId = organization.companyId?.trim();
  if (organization.kind !== 'ORIENTEERING_CLUB' || !companyId) return null;
  const abbrs = await findUserClubAbbrs(db, userId);
  const clubs = await Promise.allSettled(abbrs.map((abbr) => fetchOrisClub(abbr)));
  const match = clubs.findIndex(
    (result) => result.status === 'fulfilled' && result.value?.companyId === companyId,
  );
  if (match >= 0) return abbrs[match] ?? null;
  // Without a match an unanswered lookup is an outage, not a "no".
  const failed = clubs.find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
  return null;
}

async function grantClubVerification(
  db: AppPrismaClient,
  userId: number,
  checked: Pick<OrganizerOrganization, 'id' | 'kind' | 'companyId'>,
  abbr: string,
): Promise<OrganizerOrganization> {
  const taken = () => new ConflictError('This club already has a verified organization.');
  const organizationId = checked.id;
  const holder = await db.organizerOrganization.findUnique({
    where: { clubRegistry_clubAbbr: { clubRegistry: CLUB_REGISTRY, clubAbbr: abbr } },
    select: { id: true },
  });
  if (holder && holder.id !== organizationId) throw taken();
  try {
    return await db.$transaction(async (tx) => {
      // IČO or kind may have changed while ORIS was answering.
      const { count } = await tx.organizerOrganization.updateMany({
        where: { id: organizationId, kind: checked.kind, companyId: checked.companyId },
        data: {
          clubRegistry: CLUB_REGISTRY,
          clubAbbr: abbr,
          clubVerifiedAt: new Date(),
          clubVerifiedById: userId,
        },
      });
      if (count === 0) {
        throw new ConflictError('The organization changed during verification, try again.');
      }
      await writeAudit(tx, {
        actorId: userId,
        organizationId,
        action: 'organization.club.verify',
        targetType: 'organization',
        targetId: organizationId,
        details: { registry: CLUB_REGISTRY, abbr },
      });
      return tx.organizerOrganization.findUniqueOrThrow({ where: { id: organizationId } });
    });
  } catch (error: unknown) {
    // The unique index closes the race between the holder check and the write.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw taken();
    }
    throw error;
  }
}

/** Best effort after creation: returns null and logs instead of failing. */
export async function tryVerifyClub(
  db: AppPrismaClient,
  userId: number,
  organization: OrganizerOrganization,
): Promise<OrganizerOrganization | null> {
  try {
    const abbr = await findMatchingClub(db, userId, organization);
    return abbr ? await grantClubVerification(db, userId, organization, abbr) : null;
  } catch (error: unknown) {
    logger.warn('Club verification skipped', {
      organizationId: organization.id,
      error: String(error),
    });
    return null;
  }
}

export async function verifyOrganizerClub(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  organizationId: string,
) {
  const access = await requireOrganizationPermission(
    db,
    auth,
    organizationId,
    'organization.update',
  );
  const organization = await db.organizerOrganization.findUniqueOrThrow({
    where: { id: organizationId },
  });
  const abbr = await findMatchingClub(db, access.userId, organization);
  if (!abbr) {
    throw new ValidationError(
      'Verification needs a linked ORIS account registered in the club with this company ID.',
    );
  }
  const verified = await grantClubVerification(db, access.userId, organization, abbr);
  // Clients cache the response: a missing `myRoles` would blank the caller's roles.
  return { ...verified, myRoles: [...access.roles] };
}
