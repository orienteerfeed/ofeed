import { RegistrationFeeDiscountRef } from '../event/event-services.graphql-types.js';
import { builder } from '../../graphql/builder.js';
import { rethrowAuthzOrError } from '../../graphql/errors.js';
import { ResponseMessageRef } from '../graphql/graphql.graphql-types.js';
import { EventServiceSystemKeyRef } from '../event/event-services.graphql-types.js';
import { StartModeRef } from '../event/event.graphql-types.js';
import {
  createStartSlotVacancyForGraphQL,
  deleteStartSlotVacancyForGraphQL,
  listEventEntryAvailability,
  listClassCompetitorStartTimesForGraphQL,
  listStartSlotVacanciesByClass,
  updateStartSlotVacancyForGraphQL,
  type ClassCompetitorStartTime,
  type EntryAvailabilityAddOn,
  type EntryAvailabilityFee,
  type EntryAvailabilitySlot,
  type EntryAvailabilityClass,
  type EntryAvailabilityEntryAction,
  type EventEntryAvailability,
} from './start-slot-vacancy.service.js';

const EntryAvailabilitySlotRef = builder
  .objectRef<EntryAvailabilitySlot>('EntryAvailabilitySlot')
  .implement({
    fields: (t) => ({
      id: t.exposeInt('id'),
      startTime: t.expose('startTime', { type: 'DateTime' }),
      bibNumber: t.exposeInt('bibNumber', { nullable: true }),
    }),
  });

const EntryAvailabilityCurrencyRef = builder
  .objectRef<{ code: string; name: string }>('EntryAvailabilityCurrency')
  .implement({
    fields: (t) => ({
      code: t.exposeString('code'),
      name: t.exposeString('name'),
    }),
  });

const EntryAvailabilityFeeRef = builder
  .objectRef<EntryAvailabilityFee>('EntryAvailabilityFee')
  .implement({
    fields: (t) => ({
      amount: t.exposeFloat('amount'),
      net: t.exposeFloat('net'),
      vat: t.exposeFloat('vat'),
    }),
  });

const EntryAvailabilityClassRef = builder
  .objectRef<EntryAvailabilityClass>('EntryAvailabilityClass')
  .implement({
    fields: (t) => ({
      id: t.exposeInt('id'),
      name: t.exposeString('name'),
      sex: t.exposeString('sex'),
      minAge: t.exposeInt('minAge', { nullable: true }),
      maxAge: t.exposeInt('maxAge', { nullable: true }),
      maxNumberOfCompetitors: t.exposeInt('maxNumberOfCompetitors'),
      competitorCount: t.exposeInt('competitorCount'),
      startMode: t.field({
        type: StartModeRef,
        resolve: (cls) => cls.startMode as never,
      }),
      startTimeRequired: t.exposeBoolean('startTimeRequired', {
        description:
          'Whether an entry must choose one of the slots. False for a StartList class that ' +
          'OFeed has not drawn yet.',
      }),
      fee: t.field({
        type: EntryAvailabilityFeeRef,
        nullable: true,
        resolve: (cls) => cls.fee,
      }),
      availableCount: t.exposeInt('availableCount'),
      unlimited: t.exposeBoolean('unlimited', {
        description: 'The class has no limit; availableCount is then only a large number.',
      }),
      isFull: t.exposeBoolean('isFull'),
      slots: t.field({
        type: [EntryAvailabilitySlotRef],
        resolve: (cls) => cls.slots,
      }),
    }),
  });

const EntryActionRef = builder
  .objectRef<EntryAvailabilityEntryAction>('EntryAction')
  .implement({
    fields: (t) => ({
      key: t.field({
        type: EventServiceSystemKeyRef,
        resolve: (action) => action.key,
      }),
      enabled: t.exposeBoolean('enabled'),
      price: t.exposeFloat('price', { nullable: true }),
    }),
  });

const EventAddOnRef = builder
  .objectRef<EntryAvailabilityAddOn>('EventAddOn')
  .implement({
    fields: (t) => ({
      id: t.exposeInt('id'),
      enabled: t.exposeBoolean('enabled'),
      name: t.exposeString('name'),
      description: t.exposeString('description', { nullable: true }),
      price: t.exposeFloat('price', { nullable: true }),
      maxQuantity: t.exposeInt('maxQuantity', { nullable: true }),
    }),
  });

const EntryAvailabilityRef = builder
  .objectRef<EventEntryAvailability>('EntryAvailability')
  .implement({
    fields: (t) => ({
      registrationFeeDiscounts: t.expose('registrationFeeDiscounts', {
        type: [RegistrationFeeDiscountRef],
      }),
      entriesOpenAt: t.expose('entriesOpenAt', { type: 'DateTime', nullable: true }),
      entriesCloseAt: t.expose('entriesCloseAt', { type: 'DateTime', nullable: true }),
      currency: t.field({
        type: EntryAvailabilityCurrencyRef,
        resolve: (ea) => ea.currency,
      }),
      vatPayer: t.exposeBoolean('vatPayer'),
      vatRate: t.exposeFloat('vatRate', { nullable: true }),
      defaultStartMode: t.field({
        type: StartModeRef,
        resolve: (ea) => ea.defaultStartMode as never,
      }),
      entryActions: t.field({
        type: [EntryActionRef],
        resolve: (ea) => ea.entryActions,
      }),
      addOns: t.field({
        type: [EventAddOnRef],
        resolve: (ea) => ea.addOns,
      }),
      classes: t.field({
        type: [EntryAvailabilityClassRef],
        resolve: (ea) => ea.classes,
      }),
    }),
  });

const ClassStartSlotVacancyRef = builder
  .objectRef<{ id: number; startTime: Date; bibNumber: number | null }>('ClassStartSlotVacancy')
  .implement({
    fields: (t) => ({
      id: t.exposeInt('id'),
      startTime: t.expose('startTime', { type: 'DateTime' }),
      bibNumber: t.exposeInt('bibNumber', { nullable: true }),
    }),
  });

const ClassCompetitorStartTimeRef = builder
  .objectRef<ClassCompetitorStartTime>('ClassCompetitorStartTime')
  .implement({
    fields: (t) => ({
      id: t.exposeInt('id'),
      startTime: t.expose('startTime', { type: 'DateTime' }),
    }),
  });

const CreateStartSlotVacancyInputRef = builder.inputType('CreateStartSlotVacancyInput', {
  fields: (t) => ({
    classId: t.int({ required: true }),
    startTime: t.field({ type: 'DateTime', required: true }),
    bibNumber: t.int(),
  }),
});

const UpdateStartSlotVacancyInputRef = builder.inputType('UpdateStartSlotVacancyInput', {
  fields: (t) => ({
    id: t.int({ required: true }),
    startTime: t.field({ type: 'DateTime', required: true }),
    bibNumber: t.int(),
  }),
});

builder.queryFields((t) => ({
  eventEntryAvailability: t.field({
    type: EntryAvailabilityRef,
    nullable: true,
    args: {
      eventId: t.arg.string({ required: true }),
    },
    resolve: (_root, args, context) =>
      listEventEntryAvailability(context.prisma, args.eventId),
  }),
  classStartSlotVacancies: t.field({
    type: [ClassStartSlotVacancyRef],
    args: {
      classId: t.arg.int({ required: true }),
    },
    resolve: (_root, args, context) =>
      listStartSlotVacanciesByClass(context.prisma, args.classId),
  }),
  classCompetitorStartTimes: t.field({
    type: [ClassCompetitorStartTimeRef],
    args: {
      classId: t.arg.int({ required: true }),
    },
    resolve: (_root, args, context) =>
      listClassCompetitorStartTimesForGraphQL(context.prisma, context.auth, args.classId),
  }),
}));

builder.mutationFields((t) => ({
  createStartSlotVacancy: t.field({
    type: ClassStartSlotVacancyRef,
    args: {
      input: t.arg({ type: CreateStartSlotVacancyInputRef, required: true }),
    },
    resolve: (_root, args, context) =>
      createStartSlotVacancyForGraphQL(context.prisma, context.auth, {
        classId: args.input.classId,
        startTime: args.input.startTime,
        bibNumber: args.input.bibNumber,
      }).catch((err: unknown) =>
        rethrowAuthzOrError(err, 'Failed to create start slot vacancy'),
      ),
  }),
  updateStartSlotVacancy: t.field({
    type: ClassStartSlotVacancyRef,
    args: {
      input: t.arg({ type: UpdateStartSlotVacancyInputRef, required: true }),
    },
    resolve: (_root, args, context) =>
      updateStartSlotVacancyForGraphQL(context.prisma, context.auth, {
        id: args.input.id,
        startTime: args.input.startTime,
        bibNumber: args.input.bibNumber,
      }).catch((err: unknown) =>
        rethrowAuthzOrError(err, 'Failed to update start slot vacancy'),
      ),
  }),
  deleteStartSlotVacancy: t.field({
    type: ResponseMessageRef,
    args: {
      id: t.arg.int({ required: true }),
    },
    resolve: (_root, args, context) =>
      deleteStartSlotVacancyForGraphQL(context.prisma, context.auth, args.id).catch(
        (err: unknown) => rethrowAuthzOrError(err, 'Failed to delete start slot vacancy'),
      ),
  }),
}));
