import { eventIntegrationErrorCodeSchema, eventIntegrationProviderSchema } from '@repo/shared';

import { builder } from '../../graphql/builder.js';
import {
  listEventIntegrations,
  removeEventIntegration,
  requestEventIntegrationUpload,
  saveEventIntegration,
  type EventIntegrationSettings,
} from './event-integration.service.js';

const ProviderRef = builder.enumType('EventIntegrationProvider', {
  values: eventIntegrationProviderSchema.options,
  description: 'Service an event can send its start lists and results to (ADR 0030).',
});

const ErrorCodeRef = builder.enumType('EventIntegrationErrorCode', {
  values: eventIntegrationErrorCodeSchema.options,
  description:
    'KEY_UNREADABLE: enter the API key again. REJECTED: the service refused the upload. ' +
    'UNAVAILABLE: the service did not answer; OFeed tries again.',
});

const EventIntegrationRef = builder
  .objectRef<EventIntegrationSettings>('EventIntegration')
  .implement({
    description: 'Settings and state of one integration. The API key is write-only.',
    fields: (t) => ({
      eventId: t.exposeID('eventId'),
      provider: t.expose('provider', { type: ProviderRef }),
      available: t.exposeBoolean('available', {
        description: 'False when the data source of the event publishes results itself.',
      }),
      enabled: t.exposeBoolean('enabled'),
      hasApiKey: t.exposeBoolean('hasApiKey'),
      apiKeyHint: t.exposeString('apiKeyHint', {
        nullable: true,
        description: 'Last four characters of the stored key.',
      }),
      startListUploadedAt: t.expose('startListUploadedAt', { type: 'DateTime', nullable: true }),
      resultsUploadedAt: t.expose('resultsUploadedAt', { type: 'DateTime', nullable: true }),
      lastCheckedAt: t.expose('lastCheckedAt', { type: 'DateTime', nullable: true }),
      nextRunAt: t.expose('nextRunAt', { type: 'DateTime', nullable: true }),
      failures: t.exposeInt('failures'),
      lastErrorCode: t.field({
        type: ErrorCodeRef,
        nullable: true,
        resolve: ({ lastErrorCode }) =>
          lastErrorCode === null
            ? null
            : eventIntegrationErrorCodeSchema.catch('INTERNAL').parse(lastErrorCode),
      }),
      lastErrorDetail: t.exposeString('lastErrorDetail', { nullable: true }),
    }),
  });

builder.queryFields((t) => ({
  eventIntegrations: t.field({
    type: [EventIntegrationRef],
    args: { eventId: t.arg.string({ required: true }) },
    resolve: (_, args, ctx) => listEventIntegrations(ctx.prisma, ctx.auth, args.eventId),
  }),
}));

const target = {
  eventId: { type: 'String', required: true },
  provider: { type: ProviderRef, required: true },
} as const;

builder.mutationFields((t) => ({
  saveEventIntegration: t.field({
    type: EventIntegrationRef,
    description: 'Without apiKey the stored key stays.',
    args: {
      eventId: t.arg(target.eventId),
      provider: t.arg(target.provider),
      enabled: t.arg.boolean({ required: true }),
      apiKey: t.arg.string({ required: false }),
    },
    resolve: (_, args, ctx) =>
      saveEventIntegration(ctx.prisma, ctx.auth, { ...args, apiKey: args.apiKey ?? undefined }),
  }),
  removeEventIntegration: t.field({
    type: EventIntegrationRef,
    args: { eventId: t.arg(target.eventId), provider: t.arg(target.provider) },
    resolve: (_, args, ctx) => removeEventIntegration(ctx.prisma, ctx.auth, args),
  }),
  requestEventIntegrationUpload: t.field({
    type: EventIntegrationRef,
    description: 'Sends the current start list and results again within seconds.',
    args: { eventId: t.arg(target.eventId), provider: t.arg(target.provider) },
    resolve: (_, args, ctx) => requestEventIntegrationUpload(ctx.prisma, ctx.auth, args),
  }),
}));
