import {
  EventFormat,
  EventDiscipline,
  ExternalSource,
  SplitPublicationMode,
  StartMode,
} from '../../generated/prisma/enums.js';
import { builder } from '../../graphql/builder.js';
import { requireEventOwnerOrAdmin } from '../../utils/authz.js';
import { normalizeUtcTimeString } from '../../utils/time.js';

import { getDecryptedEventPassword } from './event.service.js';
import { isRelayDiscipline } from '../../utils/relay.js';
import { EVENT_OPENAPI } from './event.openapi.js';
import { getEventStatusSummary, type EventStatusSummary } from './event.status.service.js';

const ExternalEventProviderRef = builder.enumType(ExternalSource, {
  name: 'ExternalEventProvider',
});

const EventDisciplineRef = builder.enumType(EventDiscipline, {
  name: 'EventDiscipline',
});

const EventLifecycleStatusRef = builder.enumType('EventLifecycleStatus', {
  values: ['DRAFT', 'UPCOMING', 'LIVE', 'DONE'] as const,
});

const EventPrimaryStatusRef = builder.enumType('EventPrimaryStatus', {
  values: ['DRAFT', 'UPCOMING', 'LIVE', 'DONE'] as const,
});

const EventResultsStatusRef = builder.enumType('EventResultsStatus', {
  values: ['NONE', 'LIVE', 'UNOFFICIAL', 'OFFICIAL'] as const,
});

const EventEntriesStatusRef = builder.enumType('EventEntriesStatus', {
  values: ['CLOSED', 'OPEN'] as const,
});

const EventOfficialResultsSourceRef = builder.enumType('EventOfficialResultsSource', {
  values: ['ORIS', 'EVENTOR', 'LOCAL'] as const,
});

export const SplitPublicationModeRef = builder.enumType(SplitPublicationMode, {
  name: 'SplitPublicationMode',
});

const EventFormatRef = builder.enumType(EventFormat, {
  name: 'EventFormat',
});

export const StartModeRef = builder.enumType(StartMode, {
  name: 'StartMode',
});

const EventStatusSummaryRef = builder
  .objectRef<EventStatusSummary>('EventStatusSummary')
  .implement({
    fields: (t) => ({
      primary: t.field({
        type: EventPrimaryStatusRef,
        resolve: (summary) => summary.primary,
      }),
      lifecycle: t.field({
        type: EventLifecycleStatusRef,
        resolve: (summary) => summary.lifecycle,
      }),
      results: t.field({
        type: EventResultsStatusRef,
        resolve: (summary) => summary.results,
      }),
      entries: t.field({
        type: EventEntriesStatusRef,
        resolve: (summary) => summary.entries,
      }),
      entriesConfigured: t.exposeBoolean('entriesConfigured'),
      officialResultsUrl: t.exposeString('officialResultsUrl', { nullable: true }),
      officialResultsSource: t.field({
        type: EventOfficialResultsSourceRef,
        nullable: true,
        resolve: (summary) => summary.officialResultsSource,
      }),
      resultsOfficialAt: t.expose('resultsOfficialAt', { type: 'DateTime', nullable: true }),
      resultsOfficialCheckedAt: t.expose('resultsOfficialCheckedAt', {
        type: 'DateTime',
        nullable: true,
      }),
    }),
  });

const EventPasswordRef = builder.prismaObject('EventPassword', {
  fields: (t) => ({
    id: t.exposeString('id'),
    eventId: t.exposeString('eventId'),
    password: t.exposeString('password'),
    expiresAt: t.expose('expiresAt', { type: 'DateTime' }),
    createdAt: t.expose('createdAt', { type: 'DateTime' }),
    updatedAt: t.expose('updatedAt', { type: 'DateTime' }),
    event: t.relation('event'),
  }),
});

function buildPublicImageUrl(key: string | null | undefined, eventId: string | null | undefined) {
  if (!key || !eventId) {
    return null;
  }

  return `${EVENT_OPENAPI.basePath}/${eventId}/image`;
}

export const EventRef = builder.prismaObject('Event', {
  findUnique: (event) => ({ id: event.id }),
  fields: (t) => ({
    settlementEnabled: t.exposeBoolean('settlementEnabled'),
    id: t.exposeString('id'),
    slug: t.exposeString('slug', { nullable: true }),
    sportId: t.exposeInt('sportId'),
    name: t.exposeString('name'),
    organizer: t.exposeString('organizer', { nullable: true }),
    date: t.expose('date', { type: 'DateTime' }),
    timezone: t.exposeString('timezone'),
    zeroTime: t.string({
      select: { date: true },
      resolve: (event) => normalizeUtcTimeString(event.date) ?? '00:00:00',
    }),
    externalSource: t.field({
      type: ExternalEventProviderRef,
      nullable: true,
      resolve: (event) => event.externalSource,
    }),
    externalEventId: t.exposeString('externalEventId', { nullable: true }),
    location: t.exposeString('location', { nullable: true }),
    latitude: t.exposeFloat('latitude', { nullable: true }),
    longitude: t.exposeFloat('longitude', { nullable: true }),
    relay: t.boolean({
      select: { discipline: true },
      resolve: (event) => isRelayDiscipline(event.discipline),
    }),
    discipline: t.field({
      type: EventDisciplineRef,
      resolve: (event) => event.discipline,
    }),
    ranking: t.exposeBoolean('ranking'),
    coefRanking: t.exposeFloat('coefRanking', { nullable: true }),
    eventFormat: t.field({
      type: EventFormatRef,
      resolve: (event) => event.eventFormat,
    }),
    defaultStartMode: t.field({
      type: StartModeRef,
      resolve: (event) => event.defaultStartMode,
    }),
    countryId: t.exposeString('countryId', { nullable: true }),
    published: t.exposeBoolean('published'),
    demo: t.exposeBoolean('demo'),
    entriesOpenAt: t.expose('entriesOpenAt', { type: 'DateTime', nullable: true }),
    entriesCloseAt: t.expose('entriesCloseAt', { type: 'DateTime', nullable: true }),
    currency: t.field({
      type: 'String',
      nullable: true,
      resolve: async (event, args, ctx) => {
        if (!event.currencyId) return null;
        const currency = await ctx.prisma.currency.findUnique({
          where: { id: event.currencyId },
        });
        return currency?.iso4217Alpha3 ?? null;
      },
    }),
    vatPayer: t.exposeBoolean('vatPayer'),
    vatRate: t.float({
      nullable: true,
      select: { vatRate: true },
      resolve: (event) => event.vatRate?.toNumber() ?? null,
    }),
    lateEntryFeePercent: t.float({
      nullable: true,
      select: { lateEntryFeePercent: true },
      resolve: (event) => event.lateEntryFeePercent?.toNumber() ?? null,
    }),
    splitPublicationMode: t.field({
      type: SplitPublicationModeRef,
      resolve: (event) => event.splitPublicationMode,
    }),
    splitPublicationAt: t.expose('splitPublicationAt', { type: 'DateTime', nullable: true }),
    resultsOfficialAt: t.expose('resultsOfficialAt', { type: 'DateTime', nullable: true }),
    resultsOfficialManuallySetAt: t.expose('resultsOfficialManuallySetAt', {
      type: 'DateTime',
      nullable: true,
    }),
    // Deprecated compatibility field: the historical creator (`createdById`).
    // It is never used for authorization; ownership is the OWNER membership.
    authorId: t.int({
      nullable: true,
      deprecationReason:
        'Historical creator only; not the current owner and never an authorization signal. Use event staff queries.',
      select: { createdById: true },
      resolve: (event) => event.createdById,
    }),
    createdById: t.exposeInt('createdById', { nullable: true }),
    createdAt: t.expose('createdAt', { type: 'DateTime' }),
    updatedAt: t.expose('updatedAt', { type: 'DateTime' }),
    classes: t.relation('classes', { nullable: true }),
    sport: t.relation('sport'),
    country: t.relation('country', { nullable: true }),
    user: t.relation('createdBy', { nullable: true }),
    eventPassword: t.field({
      type: EventPasswordRef,
      nullable: true,
      select: { id: true },
      resolve: async (event, _args, context) => {
        await requireEventOwnerOrAdmin(context.prisma, context.auth, event.id);
        return (await getDecryptedEventPassword(event.id)) ?? null;
      },
    }),
    featuredImageKey: t.exposeString('featuredImageKey', { nullable: true }),
    featuredImage: t.string({
      nullable: true,
      select: { id: true, featuredImageKey: true },
      resolve: (event) => buildPublicImageUrl(event.featuredImageKey, event.id),
    }),
    statusSummary: t.field({
      type: EventStatusSummaryRef,
      select: {
        id: true,
        published: true,
        date: true,
        timezone: true,
        entriesOpenAt: true,
        entriesCloseAt: true,
        resultsOfficialAt: true,
        resultsOfficialManuallySetAt: true,
        externalSource: true,
        externalEventId: true,
      },
      resolve: (event, _args, context) => getEventStatusSummary(context.prisma, event),
    }),
  }),
});
