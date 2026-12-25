import { builder } from '../../graphql/builder.js';
import { findRadioPunches } from './punch-read.service.js';

type Page = Awaited<ReturnType<typeof findRadioPunches>>;

const RadioPunchRef = builder.objectRef<Page['items'][number]>('RadioPunch').implement({
  fields: (t) => ({
    id: t.exposeInt('id'),
    deviceId: t.exposeString('deviceId'),
    deviceName: t.exposeString('deviceName'),
    receivedAt: t.exposeString('receivedAt'),
    punchTime: t.exposeString('punchTime'),
    controlCode: t.exposeInt('controlCode'),
    // SI card numbers can exceed the signed 32-bit GraphQL Int range.
    card: t.exposeFloat('card'),
    superseded: t.exposeBoolean('superseded'),
    competitorName: t.exposeString('competitorName', { nullable: true }),
    className: t.exposeString('className', { nullable: true }),
  }),
});

const RadioPunchPageRef = builder.objectRef<Page>('RadioPunchPage').implement({
  fields: (t) => ({
    hasMore: t.exposeBoolean('hasMore'),
    items: t.field({ type: [RadioPunchRef], resolve: (page) => page.items }),
  }),
});

builder.queryFields((t) => ({
  eventRadioPunches: t.field({
    type: RadioPunchPageRef,
    args: {
      eventId: t.arg.string({ required: true }),
      beforeId: t.arg.int(),
      limit: t.arg.int(),
      controlCode: t.arg.int(),
      card: t.arg.float(),
      deviceId: t.arg.string(),
      unmatchedOnly: t.arg.boolean(),
    },
    resolve: (_, args, context) =>
      findRadioPunches(context.prisma, context.auth, {
        eventId: args.eventId,
        beforeId: args.beforeId ?? undefined,
        limit: args.limit ?? undefined,
        controlCode: args.controlCode ?? undefined,
        card: args.card ?? undefined,
        deviceId: args.deviceId ?? undefined,
        unmatchedOnly: args.unmatchedOnly ?? undefined,
      }),
  }),
}));
