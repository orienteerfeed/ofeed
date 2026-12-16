import { z } from 'zod';

/**
 * Payload contracts of offline operation commands (schemaVersion 1).
 * The envelope itself is validated by `@repo/event-core` (`validateEnvelope`).
 *
 * GDPR: payloads are stored append-only in the operation journal. They carry
 * ids, card numbers, times and amounts only — never names, birth dates or
 * card-holder data read from a SPORTident card.
 */

export const transponderIdSchema = z
  .string()
  .regex(/^(si|emit|rfid|manual):[A-Za-z0-9_-]{1,64}$/, 'Expected a namespaced transponder id');

export const siTransponderIdSchema = z
  .string()
  .regex(/^si:[1-9][0-9]{0,9}$/, 'Expected a SPORTident transponder id (si:<card number>)');

const epochMsSchema = z.number().int().min(0).max(8_640_000_000_000_000);
const competitorIdSchema = z.number().int().positive().max(4_294_967_295);
const originSchema = z.enum(['START', 'OFFICE', 'FINISH', 'IT']);

const readoutTimeSchema = z
  .object({
    timeMs: epochMsSchema.nullable(),
    ambiguous: z.boolean().default(false),
  })
  .strict();

/** Battery of a SIAC as measured by the readout station. */
export const siacBatterySchema = z
  .object({
    voltageMv: z.number().int().min(0).max(5000).nullable(),
    /** Low-battery indicator of the card; null when the reader does not give it. */
    low: z.boolean().nullable(),
    batteryDate: z.iso.date().nullable(),
  })
  .strict();
export type SiacBatteryEvidence = z.infer<typeof siacBatterySchema>;

/** Decoded, redacted readout evidence. `strict` rejects any extra (personal) fields. */
export const readoutEvidenceSchema = z
  .object({
    cardType: z.string().max(16).optional(),
    start: readoutTimeSchema.nullable(),
    finish: readoutTimeSchema.nullable(),
    check: readoutTimeSchema.nullable(),
    punches: z
      .array(
        z
          .object({
            controlCode: z.number().int().min(1).max(1023),
            timeMs: epochMsSchema.nullable(),
            ambiguous: z.boolean().default(false),
          })
          .strict()
      )
      .max(1024),
    truncated: z.boolean().default(false),
    /** Device time precision of the evidence in ms (SI cards: 1000). */
    precisionMs: z.union([z.literal(1), z.literal(10), z.literal(100), z.literal(1000)]),
    /** Reference to stored redacted raw frames, if uploaded separately. */
    rawEvidenceRef: z.string().max(128).nullable().default(null),
    /** SIAC only; absent for other cards and readers that do not report it. */
    battery: siacBatterySchema.optional(),
  })
  .strict();

export const timingReadoutRecordPayloadSchema = z
  .object({
    transponderId: transponderIdSchema,
    readAtMs: epochMsSchema,
    contentHash: z.string().regex(/^[0-9a-f]{16,64}$/),
    evidence: readoutEvidenceSchema,
  })
  .strict();

export const readoutAssignPayloadSchema = z
  .object({
    readoutCommandId: z.uuid(),
    competitorId: competitorIdSchema,
  })
  .strict();

/**
 * Removes a readout (wrong card, test read): the evidence is kept as VOIDED
 * and the competitor's result returns to its state before the readout.
 */
export const readoutVoidPayloadSchema = z
  .object({
    readoutCommandId: z.uuid(),
    reason: z.string().trim().max(500).nullable().default(null),
  })
  .strict();

const decisionBase = {
  competitorId: competitorIdSchema,
  decidedAtMs: epochMsSchema,
  reason: z.string().trim().min(1).max(500),
};

export const resultDecisionRecordPayloadSchema = z.discriminatedUnion('kind', [
  z
    .object({
      ...decisionBase,
      kind: z.literal('ACCEPT_MISSING_PUNCH'),
      position: z.number().int().min(1).max(1024),
      controlCode: z.number().int().min(1).max(1023),
    })
    .strict(),
  z
    .object({
      ...decisionBase,
      kind: z.literal('SET_STATUS'),
      status: z.enum(['Disqualified', 'DidNotFinish', 'DidNotStart', 'OverTime', 'NotCompeting']),
    })
    .strict(),
  z
    .object({
      ...decisionBase,
      kind: z.enum(['OVERRIDE_START', 'OVERRIDE_FINISH']),
      timeMs: epochMsSchema,
    })
    .strict(),
]);

export const cardAssignPayloadSchema = z
  .object({
    competitorId: competitorIdSchema,
    transponderId: siTransponderIdSchema,
    origin: originSchema.default('OFFICE'),
  })
  .strict();

export const cardReleasePayloadSchema = cardAssignPayloadSchema;

export const cashdeskSessionOpenPayloadSchema = z
  .object({
    sessionClientId: z.uuid(),
    currency: z.string().regex(/^[A-Z]{3}$/),
    openingMinor: z.number().int().min(0).max(2_000_000_000),
  })
  .strict();

export const cashdeskSessionClosePayloadSchema = z
  .object({
    sessionClientId: z.uuid(),
    closingMinor: z.number().int().min(0).max(2_000_000_000),
    note: z.string().trim().max(500).nullable().default(null),
    /**
     * Receipts the device recorded in this session. The server applies the
     * close only after it holds that many, so the expected balance is complete.
     */
    paymentCount: z.number().int().min(0).max(100_000).default(0),
  })
  .strict();

/**
 * Entry payment collected at the race office. The command id is the receipt's
 * clientPaymentId. Amounts are integer minor units of a two-decimal currency.
 */
export const paymentRecordPayloadSchema = z
  .object({
    entryId: z.string().trim().min(1).max(191),
    method: z.enum(['CASH', 'QR']),
    amountMinor: z.number().int().min(1).max(9_999_999_999),
    currency: z.string().regex(/^[A-Z]{3}$/),
    paidAtMs: epochMsSchema,
    /** Open cashdesk session the cash went into; required for CASH. */
    cashdeskSessionClientId: z.uuid().nullable().default(null),
  })
  .strict()
  .refine(payload => payload.method !== 'CASH' || payload.cashdeskSessionClientId !== null, {
    message: 'Cash payments must belong to an open cashdesk session',
    path: ['cashdeskSessionClientId'],
  });

/**
 * Returns money or takes a wrong receipt back (ADR 0026): a negative receipt.
 * `REFUND` returns the fee and lowers the order price by it; `CORRECTION`
 * keeps the price, so the amount is due again.
 */
export const paymentCompensatePayloadSchema = z
  .object({
    entryId: z.string().trim().min(1).max(191),
    kind: z.enum(['REFUND', 'CORRECTION']),
    method: z.enum(['CASH', 'QR']),
    /** Returned amount, positive minor units. */
    amountMinor: z.number().int().min(1).max(9_999_999_999),
    currency: z.string().regex(/^[A-Z]{3}$/),
    /** Free text kept with the receipt; the form asks not to write health details. */
    reason: z.string().trim().min(1).max(191),
    paidAtMs: epochMsSchema,
    /** Open cashdesk session the cash came from; required for CASH. */
    cashdeskSessionClientId: z.uuid().nullable().default(null),
  })
  .strict()
  .refine(payload => payload.method !== 'CASH' || payload.cashdeskSessionClientId !== null, {
    message: 'Cash refunds must belong to an open cashdesk session',
    path: ['cashdeskSessionClientId'],
  });

export const OPERATION_PAYLOAD_SCHEMAS = {
  'timing.readout.record': timingReadoutRecordPayloadSchema,
  'readout.assign': readoutAssignPayloadSchema,
  'readout.void': readoutVoidPayloadSchema,
  'result.decision.record': resultDecisionRecordPayloadSchema,
  'card.assign': cardAssignPayloadSchema,
  'card.release': cardReleasePayloadSchema,
  'cashdesk.session.open': cashdeskSessionOpenPayloadSchema,
  'cashdesk.session.close': cashdeskSessionClosePayloadSchema,
  'payment.record': paymentRecordPayloadSchema,
  'payment.compensate': paymentCompensatePayloadSchema,
} as const;

export type SupportedOperationCommandType = keyof typeof OPERATION_PAYLOAD_SCHEMAS;

export type TimingReadoutRecordPayload = z.infer<typeof timingReadoutRecordPayloadSchema>;
export type ReadoutAssignPayload = z.infer<typeof readoutAssignPayloadSchema>;
export type ReadoutVoidPayload = z.infer<typeof readoutVoidPayloadSchema>;
export type ResultDecisionRecordPayload = z.infer<typeof resultDecisionRecordPayloadSchema>;
export type CardAssignPayload = z.infer<typeof cardAssignPayloadSchema>;
export type CashdeskSessionOpenPayload = z.infer<typeof cashdeskSessionOpenPayloadSchema>;
export type CashdeskSessionClosePayload = z.infer<typeof cashdeskSessionClosePayloadSchema>;
export type PaymentRecordPayload = z.infer<typeof paymentRecordPayloadSchema>;
export type PaymentCompensatePayload = z.infer<typeof paymentCompensatePayloadSchema>;

/** Request body of `POST /operations/events/{eventId}/commands`. */
export const submitOperationCommandsBodySchema = z.object({
  commands: z.array(z.unknown()).min(1).max(100),
});

/** Request body of `POST /operations/events/{eventId}/offline-grants`. */
export const issueOfflineGrantBodySchema = z
  .object({
    deviceId: z.string().trim().min(1).max(128),
    hours: z.number().int().min(1).max(72).default(24),
  })
  .strict();
