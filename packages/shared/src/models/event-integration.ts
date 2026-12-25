import { z } from 'zod';

/** Services an event can send its start lists and results to (ADR 0030). */
export const eventIntegrationProviderSchema = z.enum(['ORESULTS']);
export type EventIntegrationProviderValue = z.infer<typeof eventIntegrationProviderSchema>;

export const eventIntegrationErrorCodeSchema = z.enum([
  'KEY_UNREADABLE',
  'REJECTED',
  'UNAVAILABLE',
  'INTERNAL',
]);
export type EventIntegrationErrorCode = z.infer<typeof eventIntegrationErrorCodeSchema>;

/** Visible ASCII without spaces: the provider does not document the format. */
export const integrationApiKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .regex(/^[\x21-\x7E]+$/, 'The API key must not contain spaces or special characters.');

export const eventIntegrationTargetSchema = z.object({
  eventId: z.string().min(1).max(64),
  provider: eventIntegrationProviderSchema,
});
export type EventIntegrationTarget = z.infer<typeof eventIntegrationTargetSchema>;

/** Without `apiKey` the stored key stays. */
export const saveEventIntegrationInputSchema = eventIntegrationTargetSchema.extend({
  enabled: z.boolean(),
  apiKey: integrationApiKeySchema.optional(),
});
export type SaveEventIntegrationInput = z.infer<typeof saveEventIntegrationInputSchema>;
