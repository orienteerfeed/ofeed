import { randomUUID } from 'node:crypto';
import {
  billingDetailsSchema,
  computePromoDiscount,
  entryOrderItemInputSchema,
  paymentMethodTypeSchema,
  promoCodeSchema,
} from '@repo/shared';
import { z } from 'zod';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { ConflictError, NotFoundError, ValidationError } from '../../exceptions/index.js';
import { priceCurrentEntryOrder } from '../entry/entry.service.js';
import { availablePaymentMethodsForEvent } from '../event/event-payment-methods.service.js';

type Db = AppPrismaClient | Prisma.TransactionClient;

/**
 * Server-side entry drafts for delegated registration (ADR 0038). A draft
 * holds no capacity and no start slot; it is priced and validated against the
 * live event state on every preview and again when the user approves.
 */
export const ENTRY_DRAFT_TTL_MS = 2 * 60 * 60_000;
export const MAX_ACTIVE_DRAFTS_PER_USER = 10;
export const MAX_DRAFT_ITEMS = 10;

export const draftContactSchema = z.object({
  email: z.string().trim().email().max(254),
  firstname: z.string().trim().min(1).max(191),
  lastname: z.string().trim().min(1).max(191),
});

export const draftContentSchema = z.object({
  contact: draftContactSchema,
  items: z.array(entryOrderItemInputSchema).min(1).max(MAX_DRAFT_ITEMS),
  paymentMethod: paymentMethodTypeSchema.nullable().default(null),
  promoCode: promoCodeSchema.nullable().default(null),
  payerDetails: billingDetailsSchema.nullable().default(null),
});

export type DraftContent = z.infer<typeof draftContentSchema>;

export interface StoredDraft {
  id: string;
  userId: number;
  eventId: string;
  version: number;
  expiresAt: Date;
  content: DraftContent;
}

function toStored(row: {
  id: string;
  userId: number;
  eventId: string;
  version: number;
  expiresAt: Date;
  contact: Prisma.JsonValue;
  items: Prisma.JsonValue;
}): StoredDraft {
  const contact = (row.contact ?? {}) as Record<string, unknown>;
  const content = draftContentSchema.parse({
    contact: contact.contact ?? contact,
    items: row.items,
    paymentMethod: contact.paymentMethod ?? null,
    promoCode: contact.promoCode ?? null,
    payerDetails: contact.payerDetails ?? null,
  });
  return {
    id: row.id,
    userId: row.userId,
    eventId: row.eventId,
    version: row.version,
    expiresAt: row.expiresAt,
    content,
  };
}

function toColumns(content: DraftContent) {
  return {
    contact: {
      contact: content.contact,
      paymentMethod: content.paymentMethod,
      promoCode: content.promoCode,
      payerDetails: content.payerDetails,
    } as Prisma.InputJsonValue,
    items: content.items as unknown as Prisma.InputJsonValue,
  };
}

export async function createEntryDraft(
  db: Db,
  input: { userId: number; grantId: string | null; eventId: string; content: unknown },
  now = new Date(),
): Promise<StoredDraft> {
  const content = draftContentSchema.parse(input.content);
  const active = await db.entryDraft.count({
    where: { userId: input.userId, expiresAt: { gt: now } },
  });
  if (active >= MAX_ACTIVE_DRAFTS_PER_USER) {
    throw new ConflictError(
      'Too many open entry drafts. Submit or let some expire first.',
      'DRAFT_LIMIT',
    );
  }
  const row = await db.entryDraft.create({
    data: {
      id: randomUUID(),
      userId: input.userId,
      grantId: input.grantId,
      eventId: input.eventId,
      ...toColumns(content),
      expiresAt: new Date(now.getTime() + ENTRY_DRAFT_TTL_MS),
    },
  });
  return toStored(row);
}

export async function getEntryDraft(db: Db, userId: number, draftId: string, now = new Date()) {
  const row = await db.entryDraft.findFirst({
    where: { id: draftId, userId, expiresAt: { gt: now } },
  });
  if (!row) throw new NotFoundError('Entry draft not found or expired');
  return toStored(row);
}

/** Replaces the draft content when `expectedVersion` still matches (optimistic concurrency). */
export async function updateEntryDraft(
  db: Db,
  input: { userId: number; draftId: string; expectedVersion: number; content: unknown },
  now = new Date(),
): Promise<StoredDraft> {
  const content = draftContentSchema.parse(input.content);
  const result = await db.entryDraft.updateMany({
    where: {
      id: input.draftId,
      userId: input.userId,
      version: input.expectedVersion,
      expiresAt: { gt: now },
    },
    data: {
      ...toColumns(content),
      version: { increment: 1 },
      expiresAt: new Date(now.getTime() + ENTRY_DRAFT_TTL_MS),
    },
  });
  if (result.count !== 1) {
    await getEntryDraft(db, input.userId, input.draftId, now);
    throw new ConflictError(
      'The draft was changed in the meantime. Read it again.',
      'STALE_VERSION',
    );
  }
  return getEntryDraft(db, input.userId, input.draftId, now);
}

export interface DraftQuote {
  valid: boolean;
  problems: Array<{ code: string; message: string }>;
  currency: string | null;
  items: Array<{
    index: number;
    classId: number;
    className: string | null;
    name: string;
    fee: number;
    cardRentalFee: number | null;
    startTime: string | null;
  }>;
  subtotal: number | null;
  discount: number | null;
  total: number | null;
  paymentMethods: string[];
  paymentMethodValid: boolean;
}

const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/** Validates and prices a draft against the live event state; never reserves anything. */
export async function quoteDraft(
  db: Db,
  draft: StoredDraft,
  now = new Date(),
): Promise<DraftQuote> {
  const problems: DraftQuote['problems'] = [];
  try {
    const { event, pricedItems } = await priceCurrentEntryOrder(
      db,
      draft.eventId,
      { items: draft.content.items },
      now,
    );
    let percent = 0;
    if (draft.content.promoCode) {
      try {
        const { resolvePromoCode } = await import('../entry/promo-code.service.js');
        const promo = await resolvePromoCode(db, draft.eventId, draft.content.promoCode);
        percent = promo?.discountPercent.toNumber() ?? 0;
      } catch (error) {
        if (!(error instanceof ValidationError)) throw error;
        problems.push({
          code: 'PROMO_INVALID',
          message: 'The promo code is not valid for this event.',
        });
      }
    }
    const discount = computePromoDiscount(pricedItems, percent);
    if (percent > 0 && discount.eligibleAmount <= 0) {
      problems.push({
        code: 'PROMO_NO_ELIGIBLE_ITEMS',
        message: 'The promo code does not apply to these entries.',
      });
    }
    const methods = availablePaymentMethodsForEvent({ ...event, bankAccountName: null }).map(
      (method) => method.type as string,
    );
    const paymentMethodValid =
      discount.totalAmount <= 0 ||
      (draft.content.paymentMethod !== null && methods.includes(draft.content.paymentMethod));
    if (!paymentMethodValid) {
      problems.push({
        code: 'PAYMENT_METHOD_REQUIRED',
        message: 'Choose one of the available payment methods.',
      });
    }
    const classNames = new Map(event.classes.map((cls) => [cls.id, cls.name]));
    return {
      valid: problems.length === 0,
      problems,
      currency: event.currency.iso4217Alpha3,
      items: pricedItems.map((item, index) => ({
        index,
        classId: item.classId,
        className: classNames.get(item.classId) ?? null,
        name: `${item.firstname} ${item.lastname}`,
        fee: round(item.fee),
        cardRentalFee: item.cardRentalFee === null ? null : round(item.cardRentalFee),
        startTime: item.startTime ? item.startTime.toISOString() : null,
      })),
      subtotal: discount.subtotal,
      discount: discount.discountAmount,
      total: discount.totalAmount,
      paymentMethods: methods,
      paymentMethodValid,
    };
  } catch (error) {
    if (error instanceof ValidationError || error instanceof ConflictError) {
      const code = error instanceof ConflictError ? (error.errorCode ?? 'CONFLICT') : 'INVALID';
      problems.push({ code, message: error.message });
      return {
        valid: false,
        problems,
        currency: null,
        items: [],
        subtotal: null,
        discount: null,
        total: null,
        paymentMethods: [],
        paymentMethodValid: false,
      };
    }
    throw error;
  }
}

/** Comparable price fingerprint used to detect changes between proposal and approval. */
export function priceFingerprint(quote: DraftQuote) {
  return {
    currency: quote.currency,
    total: quote.total,
    items: quote.items.map((item) => [item.classId, item.fee, item.cardRentalFee, item.startTime]),
  };
}
