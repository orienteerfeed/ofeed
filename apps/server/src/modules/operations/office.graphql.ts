import { OFFICE_TRANSACTION_ERRORS, type QrPaymentInstruction } from '@repo/shared';

import { builder } from '../../graphql/builder.js';
import { EntryItemActionKeyRef } from '../entry/entry.graphql-types.js';
import {
  getEventCashdeskSettings,
  setEventCashdeskRefundLimit,
  type EventCashdeskSettings,
} from './cashdesk-settings.service.js';
import {
  createOfficeTransaction,
  getOfficeQrPayment,
  type OfficeTransactionOutcome,
} from './office-transaction.service.js';
import {
  listOfficeCompetitors,
  listOfficeOrders,
  type OfficeListedCompetitor,
  type OfficeOrder,
  type OfficeOrderItem,
  type OfficeOrders,
} from './office.service.js';

const EntryInputRef = builder.inputType('OfficeEntryInput', {
  description: 'A competitor entered at the race office.',
  fields: (t) => ({
    classId: t.int({ required: true }),
    firstname: t.string({ required: true }),
    lastname: t.string({ required: true }),
    registration: t.string({ description: 'Required without birthYear, for example ABC9501.' }),
    birthYear: t.int(),
    organisation: t.string(),
    note: t.string(),
    card: t.float({
      description:
        'SI card number in hand, also a rented one. May be missing only while the class has ' +
        'no start list yet.',
    }),
    cardRental: t.boolean({ defaultValue: false }),
    startTime: t.field({
      type: 'DateTime',
      description: 'A free start time; required for classes with a start list.',
    }),
  }),
});

const ChangeInputRef = builder.inputType('OfficeChangeInput', {
  description: 'Changes of one entered competitor; only the changed fields.',
  fields: (t) => ({
    competitorId: t.int({ required: true }),
    classId: t.int(),
    startTime: t.field({
      type: 'DateTime',
      description: 'A free start time, with classId one of the new class.',
    }),
    card: t.float(),
    firstname: t.string(),
    lastname: t.string(),
    birthYear: t.int({ description: 'Only checks the age limit of the new class.' }),
  }),
});

const ContactInputRef = builder.inputType('OfficeContactInput', {
  fields: (t) => ({
    firstname: t.string(),
    lastname: t.string(),
    email: t.string({ description: 'Gets the confirmation e-mail.' }),
  }),
});

const TransactionInputRef = builder.inputType('OfficeTransactionInput', {
  fields: (t) => ({
    eventId: t.string({ required: true }),
    requestId: t.string({
      required: true,
      description: 'Client UUID; the same id and data return the first result for 24 hours.',
    }),
    cashdeskSessionClientId: t.string({
      description: 'The open cash desk of the device. Optional only with cashdesk.optional.',
    }),
    contact: t.field({ type: ContactInputRef }),
    feeWaived: t.boolean({
      defaultValue: false,
      description: 'Nothing is due. Needs cashdesk.optional.',
    }),
    entries: t.field({ type: [EntryInputRef] }),
    changes: t.field({ type: [ChangeInputRef] }),
  }),
});

const QrPaymentRef = builder.objectRef<QrPaymentInstruction>('OfficeQrPayment').implement({
  fields: (t) => ({
    payload: t.exposeString('payload', { description: 'SPAYD text of the QR code.' }),
    bankAccountIban: t.exposeString('bankAccountIban'),
    bankAccountName: t.exposeString('bankAccountName', { nullable: true }),
    amount: t.exposeFloat('amount'),
    currency: t.exposeString('currency'),
    paymentReference: t.exposeString('paymentReference'),
  }),
});

const TransactionResultRef = builder
  .objectRef<OfficeTransactionOutcome>('OfficeTransactionResult')
  .implement({
    fields: (t) => ({
      entryId: t.exposeString('entryId'),
      competitorIds: t.exposeIntList('competitorIds'),
      paymentReference: t.exposeString('paymentReference'),
      currency: t.exposeString('currency'),
      totalMinor: t.exposeFloat('totalMinor', { description: 'Amount due in minor units.' }),
      qrPayment: t.field({
        type: QrPaymentRef,
        nullable: true,
        resolve: (result) => result.qrPayment,
      }),
    }),
  });

const CompetitorRef = builder.objectRef<OfficeListedCompetitor>('OfficeCompetitor').implement({
  fields: (t) => ({
    id: t.exposeInt('id'),
    firstname: t.exposeString('firstname'),
    lastname: t.exposeString('lastname'),
    registration: t.exposeString('registration'),
    organisation: t.exposeString('organisation', { nullable: true }),
    classId: t.exposeInt('classId'),
    className: t.exposeString('className'),
    card: t.exposeFloat('card', { nullable: true }),
    bibNumber: t.exposeInt('bibNumber', { nullable: true }),
    startTime: t.expose('startTime', { type: 'DateTime', nullable: true }),
    status: t.exposeString('status'),
  }),
});

const OrderItemRef = builder.objectRef<OfficeOrderItem>('OfficeOrderItem').implement({
  fields: (t) => ({
    id: t.exposeInt('id'),
    competitorId: t.exposeInt('competitorId', { nullable: true }),
    actionKey: t.field({ type: EntryItemActionKeyRef, resolve: (item) => item.actionKey }),
    firstname: t.exposeString('firstname'),
    lastname: t.exposeString('lastname'),
    registration: t.exposeString('registration', { nullable: true }),
    organisation: t.exposeString('organisation', { nullable: true }),
    className: t.exposeString('className'),
    card: t.exposeFloat('card', { nullable: true }),
    cardRental: t.exposeBoolean('cardRental'),
    startTime: t.expose('startTime', { type: 'DateTime', nullable: true }),
  }),
});

const OrderRef = builder.objectRef<OfficeOrder>('OfficeOrder').implement({
  fields: (t) => ({
    id: t.exposeString('id'),
    paymentReference: t.exposeString('paymentReference'),
    status: t.exposeString('status'),
    contactFirstname: t.exposeString('contactFirstname'),
    contactLastname: t.exposeString('contactLastname'),
    currency: t.exposeString('currency'),
    totalMinor: t.exposeFloat('totalMinor'),
    receivedMinor: t.exposeFloat('receivedMinor'),
    outstandingMinor: t.exposeFloat('outstandingMinor'),
    refundedMinor: t.exposeFloat('refundedMinor'),
    legacyPaid: t.exposeBoolean('legacyPaid'),
    createdAt: t.expose('createdAt', { type: 'DateTime' }),
    items: t.field({ type: [OrderItemRef], resolve: (order) => order.items }),
  }),
});

const OrdersRef = builder.objectRef<OfficeOrders>('OfficeOrders').implement({
  fields: (t) => ({
    waiting: t.field({
      type: [OrderRef],
      description: 'Not processed yet, oldest first.',
      resolve: (orders) => orders.waiting,
    }),
    unpaid: t.field({
      type: [OrderRef],
      description: 'Processed and still due, newest first.',
      resolve: (orders) => orders.unpaid,
    }),
    recent: t.field({
      type: [OrderRef],
      description: 'Last processed, newest first.',
      resolve: (orders) => orders.recent,
    }),
    rentalCards: t.field({
      type: ['Float'],
      description: 'Rental cards nobody holds.',
      resolve: (orders) => orders.rentalCards,
    }),
  }),
});

const CashdeskSettingsRef = builder
  .objectRef<EventCashdeskSettings>('EventCashdeskSettings')
  .implement({
    fields: (t) => ({
      eventId: t.exposeString('eventId'),
      currency: t.exposeString('currency'),
      refundLimitMinor: t.exposeFloat('refundLimitMinor', {
        nullable: true,
        description:
          'Most a cash desk operator may return per entry, in minor units; null means nothing.',
      }),
    }),
  });

builder.queryField('eventCashdeskSettings', (t) =>
  t.field({
    type: CashdeskSettingsRef,
    description: 'Needs payments.read.',
    args: { eventId: t.arg.string({ required: true }) },
    resolve: (_, args, ctx) => getEventCashdeskSettings(ctx.prisma, ctx.auth, args.eventId),
  }),
);

builder.mutationField('setEventCashdeskRefundLimit', (t) =>
  t.field({
    type: CashdeskSettingsRef,
    description: 'Needs payments.refund. Null stops refunds by cash desk operators.',
    args: {
      eventId: t.arg.string({ required: true }),
      refundLimitMinor: t.arg.float(),
    },
    resolve: (_, args, ctx) =>
      setEventCashdeskRefundLimit(ctx.prisma, ctx.auth, {
        eventId: args.eventId,
        refundLimitMinor: args.refundLimitMinor ?? null,
      }),
  }),
);

builder.queryFields((t) => ({
  officeCompetitors: t.field({
    type: [CompetitorRef],
    description: 'Everybody entered in the event, by name. Needs competitors.read.',
    args: { eventId: t.arg.string({ required: true }) },
    resolve: (_, args, ctx) => listOfficeCompetitors(ctx.prisma, ctx.auth, args.eventId),
  }),
  officeOrders: t.field({
    type: OrdersRef,
    description: 'Waiting, unpaid and last processed orders. Needs payments.read.',
    args: { eventId: t.arg.string({ required: true }) },
    resolve: (_, args, ctx) => listOfficeOrders(ctx.prisma, ctx.auth, args.eventId),
  }),
  officeQrPayment: t.field({
    type: QrPaymentRef,
    nullable: true,
    description:
      'QR payment of the rest an order owes; null when nothing is due or the event does not ' +
      'offer QR payments. Needs payments.read.',
    args: {
      eventId: t.arg.string({ required: true }),
      entryId: t.arg.string({ required: true }),
    },
    resolve: (_, args, ctx) => getOfficeQrPayment(ctx.prisma, ctx.auth, args.eventId, args.entryId),
  }),
}));

builder.mutationField('officeTransactionCreate', (t) =>
  t.field({
    type: TransactionResultRef,
    description:
      'Enters competitors and changes entered ones at the race office with one payment. ' +
      'Entries need entries.create, changes competitors.update. ' +
      `Error codes: ${OFFICE_TRANSACTION_ERRORS.join(', ')}, REQUEST_ID_REUSED.`,
    args: { input: t.arg({ type: TransactionInputRef, required: true }) },
    resolve: (_, { input }, ctx) =>
      createOfficeTransaction(ctx.prisma, ctx.auth, {
        eventId: input.eventId,
        requestId: input.requestId,
        cashdeskSessionClientId: input.cashdeskSessionClientId ?? null,
        feeWaived: input.feeWaived ?? false,
        contact: input.contact
          ? {
              firstname: input.contact.firstname ?? undefined,
              lastname: input.contact.lastname ?? undefined,
              email: input.contact.email ?? undefined,
            }
          : undefined,
        entries: (input.entries ?? []).map((entry) => ({
          classId: entry.classId,
          firstname: entry.firstname,
          lastname: entry.lastname,
          registration: entry.registration ?? undefined,
          birthYear: entry.birthYear ?? undefined,
          organisation: entry.organisation ?? undefined,
          note: entry.note ?? undefined,
          card: entry.card ?? undefined,
          cardRental: entry.cardRental ?? false,
          startTime: entry.startTime?.toISOString(),
        })),
        changes: (input.changes ?? []).map((change) => ({
          competitorId: change.competitorId,
          classId: change.classId ?? undefined,
          startTime: change.startTime?.toISOString(),
          card: change.card ?? undefined,
          firstname: change.firstname ?? undefined,
          lastname: change.lastname ?? undefined,
          birthYear: change.birthYear ?? undefined,
        })),
      }),
  }),
);
