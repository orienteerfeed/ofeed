import { z } from 'zod';

/** JSON stored in Protocol.newValue for `punch_store` changelog entries. */
export const punchStorePayloadSchema = z.object({
  punchId: z.number().int().positive(),
  card: z.number().int().positive(),
  /** 0 start, -1 finish, -2 check, otherwise the control code. */
  controlCode: z.number().int(),
  punchTime: z.string().datetime({ offset: true }),
  source: z.enum(['SRR', 'READOUT']),
});

export type PunchStorePayload = z.infer<typeof punchStorePayloadSchema>;

/** Returns null for values that are not a punch payload (legacy or damaged rows). */
export function parsePunchStorePayload(value: string | null | undefined): PunchStorePayload | null {
  if (!value) return null;
  let json: unknown;
  try {
    json = JSON.parse(value);
  } catch {
    return null;
  }
  const result = punchStorePayloadSchema.safeParse(json);
  return result.success ? result.data : null;
}
