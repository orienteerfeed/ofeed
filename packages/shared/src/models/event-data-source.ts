import { z } from 'zod';

/** System of record of an event (ADR 0022). */
export const eventDataSourceSchema = z.enum(['OFEED', 'ORIS', 'QUICKEVENT', 'MEOS', 'IOF_XML']);
export type EventDataSourceValue = z.infer<typeof eventDataSourceSchema>;

/** `source: null` removes the setting (allowed only without imported data). */
export const setEventDataSourceInputSchema = z.object({
  eventId: z.string().min(1).max(64),
  source: eventDataSourceSchema.nullable(),
});
export type SetEventDataSourceInput = z.infer<typeof setEventDataSourceInputSchema>;
