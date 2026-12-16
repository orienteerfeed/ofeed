import { z } from 'zod';

import { registrationPattern } from './entry.js';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform(value => value || undefined)
    .optional();

const cardNumber = z.number().int().positive().max(4_294_967_295);
const name = z.string().trim().min(1).max(191);
const startTime = z.iso.datetime({ offset: true });

/** A competitor entered at the race office. */
export const officeEntryInputSchema = z
  .object({
    classId: z.number().int().positive(),
    firstname: name,
    lastname: name,
    registration: z
      .string()
      .trim()
      .toUpperCase()
      .regex(registrationPattern, 'Invalid registration format.')
      .optional(),
    birthYear: z.number().int().min(1900).max(2100).optional(),
    organisation: optionalText(191),
    note: optionalText(191),
    /**
     * The card in hand, also a rented one. It may be missing only while the
     * class has no start list yet.
     */
    card: cardNumber.optional(),
    cardRental: z.boolean().default(false),
    /** One of the free start times; only for classes with a start list. */
    startTime: startTime.optional(),
  })
  .strict()
  .refine(value => value.registration !== undefined || value.birthYear !== undefined, {
    message: 'Either registration or birthYear is required.',
    path: ['registration'],
  });

/** Changes of one competitor who is already entered; only the changed fields. */
export const officeChangeInputSchema = z
  .object({
    competitorId: z.number().int().positive(),
    classId: z.number().int().positive().optional(),
    /** With `classId` a free start time of the new class. */
    startTime: startTime.optional(),
    card: cardNumber.optional(),
    firstname: name.optional(),
    lastname: name.optional(),
    /** Only checks the age limit of the new class; it is not stored. */
    birthYear: z.number().int().min(1900).max(2100).optional(),
  })
  .strict()
  .refine(
    value =>
      [value.classId, value.startTime, value.card, value.firstname, value.lastname].some(
        field => field !== undefined
      ),
    { message: 'At least one change is required.' }
  );

/** Who to contact about the entries. Every part is optional. */
export const officeContactSchema = z
  .object({
    firstname: optionalText(191),
    lastname: optionalText(191),
    email: z.preprocess(
      value => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().trim().email().max(254).optional()
    ),
  })
  .strict();

export const OFFICE_TRANSACTION_MAX_ITEMS = 50;

/**
 * Everything one customer arranges at the race office, paid at once (ADR 0029).
 * `requestId` makes a repeated request return the first result.
 */
export const officeTransactionInputSchema = z
  .object({
    eventId: z.string().min(1).max(191),
    requestId: z.uuid(),
    /** The open cash desk of this device; may be missing only with `cashdesk.optional`. */
    cashdeskSessionClientId: z.uuid().nullable().default(null),
    contact: officeContactSchema.optional(),
    /** Nothing is due; needs `cashdesk.optional`. */
    feeWaived: z.boolean().default(false),
    entries: z.array(officeEntryInputSchema).max(OFFICE_TRANSACTION_MAX_ITEMS).default([]),
    changes: z.array(officeChangeInputSchema).max(OFFICE_TRANSACTION_MAX_ITEMS).default([]),
  })
  .strict()
  .refine(value => value.entries.length + value.changes.length > 0, {
    message: 'The transaction is empty.',
    path: ['entries'],
  })
  .refine(
    value =>
      new Set(value.changes.map(change => change.competitorId)).size === value.changes.length,
    { message: 'A competitor may have only one change.', path: ['changes'] }
  );

export type OfficeEntryInput = z.input<typeof officeEntryInputSchema>;
export type OfficeChangeInput = z.input<typeof officeChangeInputSchema>;
export type OfficeContact = z.input<typeof officeContactSchema>;
export type OfficeTransactionInput = z.input<typeof officeTransactionInputSchema>;

/** Ids and amounts only: the answer is stored to repeat it (ADR 0026). */
export const officeTransactionResultSchema = z.object({
  entryId: z.string(),
  competitorIds: z.array(z.number().int()),
  paymentReference: z.string(),
  currency: z.string(),
  totalMinor: z.number().int(),
});

export type OfficeTransactionResult = z.infer<typeof officeTransactionResultSchema>;

/** Codes of refused race office transactions (GraphQL `extensions.code`). */
export const OFFICE_TRANSACTION_ERRORS = [
  'CASHDESK_NOT_OPEN',
  'PAYMENT_UNAVAILABLE',
  'ENTRIES_NOT_CONFIGURED',
  'ENTRIES_NOT_OPEN',
  'ENTRIES_CLOSED',
  'CLASS_FULL',
  'SLOT_TAKEN',
  'CARD_REQUIRED',
  'CARD_TAKEN',
  'RENTAL_CARD_UNAVAILABLE',
  'COMPETITOR_ALREADY_ENTERED',
  'COMPETITOR_NOT_FOUND',
  'CHANGE_NOT_OFFERED',
  'COMPETITOR_STARTED',
  'START_LIST_LOCKED',
] as const;

export type OfficeTransactionError = (typeof OFFICE_TRANSACTION_ERRORS)[number];

/** `Event.cashdeskRefundLimit` is DECIMAL(10,2). */
export const CASHDESK_REFUND_LIMIT_MAX_MINOR = 9_999_999_999;

/** How much a cash desk operator may return per entry; null means nothing. */
export const setCashdeskRefundLimitInputSchema = z.object({
  eventId: z.string().trim().min(1).max(191),
  refundLimitMinor: z.number().int().min(1).max(CASHDESK_REFUND_LIMIT_MAX_MINOR).nullable(),
});
export type SetCashdeskRefundLimitInput = z.infer<typeof setCashdeskRefundLimitInputSchema>;
