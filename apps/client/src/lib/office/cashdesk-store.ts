import { z } from 'zod';

/**
 * The open cashdesk session of this browser for one event. The commands
 * themselves live in the offline journal; this record only lets the desk
 * continue after a reload (session id, the open command to depend on and the
 * receipts to count at close). It holds no personal data: entries are
 * referenced by id and payment reference.
 */
const paymentSchema = z.object({
  commandId: z.string().min(1),
  entryId: z.string().min(1),
  paymentReference: z.string(),
  method: z.enum(['CASH', 'QR']),
  /** Negative for a refund. */
  amountMinor: z
    .number()
    .int()
    .refine(value => value !== 0),
  paidAtMs: z.number().int(),
});

const sessionSchema = z.object({
  version: z.literal(1),
  sessionClientId: z.uuid(),
  openCommandId: z.string().min(1),
  currency: z.string().regex(/^[A-Z]{3}$/),
  openingMinor: z.number().int().min(0),
  openedAtMs: z.number().int(),
  payments: z.array(paymentSchema),
});

export type CashdeskPayment = z.infer<typeof paymentSchema>;
export type CashdeskSessionRecord = z.infer<typeof sessionSchema>;

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const cashdeskStorageKey = (eventId: string) =>
  `ofeed:cashdesk:${eventId}`;

/** The stored session, or null when there is none or it is unreadable. */
export function loadCashdesk(
  storage: KeyValueStorage,
  eventId: string
): CashdeskSessionRecord | null {
  const raw = storage.getItem(cashdeskStorageKey(eventId));
  if (raw === null) return null;
  try {
    const parsed = sessionSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function saveCashdesk(
  storage: KeyValueStorage,
  eventId: string,
  record: CashdeskSessionRecord
): void {
  storage.setItem(cashdeskStorageKey(eventId), JSON.stringify(record));
}

export function clearCashdesk(storage: KeyValueStorage, eventId: string): void {
  storage.removeItem(cashdeskStorageKey(eventId));
}

/** Cash the drawer should hold: opening balance plus cash receipts and refunds. */
export function expectedCashMinor(record: CashdeskSessionRecord): number {
  return record.payments
    .filter(payment => payment.method === 'CASH')
    .reduce((sum, payment) => sum + payment.amountMinor, record.openingMinor);
}
