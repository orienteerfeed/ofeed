import { createQrPaymentInstruction } from '@repo/shared';
import { z } from 'zod';
import env from '../../../config/env.js';
import { availablePaymentMethodsForEvent } from '../../event/event-payment-methods.service.js';
import {
  createEntryDraft,
  draftContentSchema,
  getEntryDraft,
  quoteDraft,
  updateEntryDraft,
  type StoredDraft,
} from '../../operation-proposal/entry-draft.service.js';
import {
  approvalUrl,
  getProposalForUser,
  proposeEntryCancellation,
  proposeEntryOrder,
} from '../../operation-proposal/operation-proposal.service.js';
import { McpToolError, defineTool, notFound, type McpToolContext } from '../mcp-tool.js';
import { classIdSchema, eventIdSchema, eventVisibility, iso, limitSchema } from './common.js';

const uuidSchema = z.string().uuid();
const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8)
  .max(128)
  .regex(/^[A-Za-z0-9._:-]+$/)
  .describe('Unique key per intended submission; reuse it when retrying the same request');

const quoteSchema = z.object({
  valid: z.boolean(),
  problems: z.array(z.object({ code: z.string(), message: z.string() })),
  currency: z.string().nullable(),
  items: z.array(
    z.object({
      index: z.number(),
      classId: z.number(),
      className: z.string().nullable(),
      name: z.string(),
      fee: z.number(),
      cardRentalFee: z.number().nullable(),
      startTime: z.string().nullable(),
    }),
  ),
  subtotal: z.number().nullable(),
  discount: z.number().nullable(),
  total: z.number().nullable(),
  paymentMethods: z.array(z.string()),
  paymentMethodValid: z.boolean(),
});

const draftViewSchema = z.object({
  draftId: z.string(),
  eventId: z.string(),
  version: z.number(),
  expiresAt: z.string(),
  content: z.object({
    contact: z.object({ email: z.string(), firstname: z.string(), lastname: z.string() }),
    items: z.array(z.record(z.string(), z.unknown())),
    paymentMethod: z.string().nullable(),
    promoCode: z.string().nullable(),
  }),
  quote: quoteSchema,
});

const draftView = (draft: StoredDraft, quote: z.infer<typeof quoteSchema>) => ({
  draftId: draft.id,
  eventId: draft.eventId,
  version: draft.version,
  expiresAt: draft.expiresAt.toISOString(),
  content: {
    contact: draft.content.contact,
    items: draft.content.items as unknown as Array<Record<string, unknown>>,
    paymentMethod: draft.content.paymentMethod,
    promoCode: draft.content.promoCode,
  },
  quote,
});

const draftInputSchema = draftContentSchema
  .omit({ payerDetails: true })
  .partial({ contact: true, paymentMethod: true, promoCode: true });

async function defaultContact(ctx: McpToolContext) {
  const user = await ctx.db.user.findFirst({
    where: { id: ctx.principal.userId, deletedAt: null },
    select: { email: true, firstname: true, lastname: true },
  });
  if (!user) throw new Error('Delegated user disappeared');
  return { email: user.email, firstname: user.firstname, lastname: user.lastname };
}

export const getEventEntryOptions = defineTool({
  name: 'get_event_entry_options',
  title: 'Get event entry options',
  description:
    'Everything needed before registering: entry window, late-entry surcharge, classes with fees, age limits, capacity and free places, start-time selection, card rental and payment methods.',
  risk: 'R0',
  category: 'read',
  scopes: ['events:read'],
  weight: 2,
  input: z.object({ eventId: eventIdSchema }),
  output: z.object({
    entriesOpenAt: z.string().nullable(),
    entriesCloseAt: z.string().nullable(),
    entriesOpen: z.boolean(),
    lateEntrySurchargePercent: z.number().nullable(),
    currency: z.string(),
    cardRental: z.object({ available: z.boolean(), price: z.number().nullable() }),
    paymentMethods: z.array(z.string()),
    classes: z.array(
      z.object({
        id: z.number(),
        name: z.string(),
        fee: z.number().nullable(),
        minAge: z.number().nullable(),
        maxAge: z.number().nullable(),
        sex: z.string(),
        capacity: z.number().nullable(),
        freePlaces: z.number().nullable(),
        startTimeSelection: z.boolean(),
        lateEntryFeeDisabled: z.boolean(),
      }),
    ),
  }),
  async handler(ctx, input) {
    const visibility = await eventVisibility(ctx, input.eventId);
    if (!visibility.published) throw notFound('Event');
    const event = await ctx.db.event.findUnique({
      where: { id: input.eventId },
      select: {
        id: true,
        entriesOpenAt: true,
        entriesCloseAt: true,
        lateEntryFeePercent: true,
        defaultStartMode: true,
        ofeedPaymentAvailable: true,
        bankAccountIban: true,
        currency: { select: { iso4217Alpha3: true } },
        paymentMethods: {
          orderBy: { position: 'asc' },
          select: {
            type: true,
            enabled: true,
            position: true,
            displayName: true,
            paymentLinkTemplate: true,
          },
        },
        services: { where: { systemKey: 'CARD_RENTAL' }, select: { active: true, price: true } },
        classes: {
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          take: 500,
          select: {
            id: true,
            name: true,
            fee: true,
            minAge: true,
            maxAge: true,
            sex: true,
            startMode: true,
            maxNumberOfCompetitors: true,
            lateEntryFeeDisabled: true,
            _count: {
              select: {
                competitors: true,
                entryItems: {
                  where: {
                    competitorId: null,
                    entry: { status: { in: ['RECEIVED', 'APPROVED'] } },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!event) throw notFound('Event');
    const now = ctx.now;
    const configured = Boolean(event.entriesOpenAt || event.entriesCloseAt);
    const open =
      configured &&
      (!event.entriesOpenAt || now >= event.entriesOpenAt) &&
      (!event.entriesCloseAt || now <= event.entriesCloseAt);
    const rental = event.services[0];
    return {
      entriesOpenAt: iso(event.entriesOpenAt),
      entriesCloseAt: iso(event.entriesCloseAt),
      entriesOpen: open,
      lateEntrySurchargePercent: event.lateEntryFeePercent?.toNumber() ?? null,
      currency: event.currency.iso4217Alpha3,
      cardRental: { available: rental?.active ?? false, price: rental?.price?.toNumber() ?? null },
      paymentMethods: availablePaymentMethodsForEvent({ ...event, bankAccountName: null }).map(
        (method) => method.type,
      ),
      classes: event.classes.map((cls) => ({
        id: cls.id,
        name: cls.name,
        fee: cls.fee?.toNumber() ?? null,
        minAge: cls.minAge,
        maxAge: cls.maxAge,
        sex: cls.sex,
        capacity: cls.maxNumberOfCompetitors,
        // Pending (unprocessed) orders also hold places; the final check happens at approval.
        freePlaces:
          cls.maxNumberOfCompetitors === null
            ? null
            : Math.max(
                0,
                cls.maxNumberOfCompetitors - cls._count.competitors - cls._count.entryItems,
              ),
        startTimeSelection: (cls.startMode ?? event.defaultStartMode) === 'StartList',
        lateEntryFeeDisabled: cls.lateEntryFeeDisabled,
      })),
    };
  },
});

export const getAvailableStartSlots = defineTool({
  name: 'get_available_start_slots',
  title: 'Get available start slots',
  description:
    'Free start times of a class that lets entrants choose a start time. Slots are not reserved until the entry is approved.',
  risk: 'R0',
  category: 'read',
  scopes: ['events:read'],
  weight: 2,
  input: z.object({ eventId: eventIdSchema, classId: classIdSchema, limit: limitSchema(200, 100) }),
  output: z.object({ slots: z.array(z.string()), total: z.number() }),
  async handler(ctx, input) {
    const visibility = await eventVisibility(ctx, input.eventId);
    if (!visibility.published) throw notFound('Event');
    const cls = await ctx.db.class.findFirst({
      where: { id: input.classId, eventId: input.eventId },
      select: {
        startSlotVacancies: { select: { startTime: true }, orderBy: { startTime: 'asc' } },
        competitors: { where: { startTime: { not: null } }, select: { startTime: true } },
        entryItems: {
          where: { competitorId: null, entry: { status: { in: ['RECEIVED', 'APPROVED'] } } },
          select: { startTime: true },
        },
      },
    });
    if (!cls) throw notFound('Class');
    const taken = new Set(
      [...cls.competitors, ...cls.entryItems]
        .map((row) => row.startTime?.getTime())
        .filter((value): value is number => value !== undefined),
    );
    const free = cls.startSlotVacancies
      .map((slot) => slot.startTime)
      .filter((time) => !taken.has(time.getTime()) && time > ctx.now);
    return {
      slots: free.slice(0, input.limit).map((time) => time.toISOString()),
      total: free.length,
    };
  },
});

export const createEntryDraftTool = defineTool({
  name: 'create_entry_draft',
  title: 'Create entry draft',
  description:
    'Creates a server-side entry draft (up to 10 competitors) and returns its validation and price. A draft reserves nothing. Contact details default to the signed-in user. Each item needs a registration number or birth year, and an SI card number or cardRental=true.',
  risk: 'R2',
  category: 'write',
  scopes: ['entries:write'],
  feature: 'registration',
  weight: 3,
  input: z.object({ eventId: eventIdSchema, draft: draftInputSchema }),
  output: draftViewSchema,
  async handler(ctx, input) {
    const visibility = await eventVisibility(ctx, input.eventId);
    if (!visibility.published) throw notFound('Event');
    const draft = await createEntryDraft(
      ctx.db,
      {
        userId: ctx.principal.userId,
        grantId: ctx.principal.grantId,
        eventId: input.eventId,
        content: {
          ...input.draft,
          contact: input.draft.contact ?? (await defaultContact(ctx)),
        },
      },
      ctx.now,
    );
    return draftView(draft, await quoteDraft(ctx.db, draft, ctx.now));
  },
});

export const updateEntryDraftTool = defineTool({
  name: 'update_entry_draft',
  title: 'Update entry draft',
  description:
    'Replaces the content of an entry draft. Pass the version you last read; a stale version is rejected.',
  risk: 'R2',
  category: 'write',
  scopes: ['entries:write'],
  feature: 'registration',
  weight: 3,
  input: z.object({
    draftId: uuidSchema,
    version: z.number().int().positive(),
    draft: draftInputSchema,
  }),
  output: draftViewSchema,
  async handler(ctx, input) {
    const current = await getEntryDraft(ctx.db, ctx.principal.userId, input.draftId, ctx.now);
    const draft = await updateEntryDraft(
      ctx.db,
      {
        userId: ctx.principal.userId,
        draftId: input.draftId,
        expectedVersion: input.version,
        content: {
          ...input.draft,
          contact: input.draft.contact ?? current.content.contact,
        },
      },
      ctx.now,
    );
    return draftView(draft, await quoteDraft(ctx.db, draft, ctx.now));
  },
});

export const previewEntryOrder = defineTool({
  name: 'preview_entry_order',
  title: 'Preview entry order',
  description:
    'Validates an entry draft against the current entry rules and returns the exact price breakdown (fees, late-entry surcharge, card rental, discount, total). Also use it as the entry price check.',
  risk: 'R1',
  category: 'read',
  scopes: ['entries:read'],
  weight: 3,
  input: z.object({ draftId: uuidSchema }),
  output: draftViewSchema,
  async handler(ctx, input) {
    const draft = await getEntryDraft(ctx.db, ctx.principal.userId, input.draftId, ctx.now);
    return draftView(draft, await quoteDraft(ctx.db, draft, ctx.now));
  },
});

const proposalOutput = z.object({
  proposalId: z.string(),
  status: z.string(),
  confirmationUrl: z.string(),
  expiresAt: z.string(),
  replayed: z.boolean(),
  instructions: z.string(),
});

export const submitEntryOrder = defineTool({
  name: 'submit_entry_order',
  title: 'Submit entry order for approval',
  description:
    'Prepares a binding entry order from a valid draft. Nothing is ordered yet: give the user the confirmationUrl, where they review the entry and price and approve it in OFeed. Then poll get_operation_status.',
  risk: 'R4',
  category: 'write',
  scopes: ['entries:write'],
  feature: 'registration',
  weight: 10,
  input: z.object({ draftId: uuidSchema, idempotencyKey: idempotencyKeySchema }),
  output: proposalOutput,
  async handler(ctx, input) {
    const { proposal, replayed } = await proposeEntryOrder(
      ctx.db,
      {
        userId: ctx.principal.userId,
        clientRowId: ctx.principal.clientRowId,
        grantId: ctx.principal.grantId,
      },
      input,
      ctx.now,
    );
    return {
      proposalId: proposal.id,
      status: proposal.status,
      confirmationUrl: approvalUrl(proposal.id),
      expiresAt: proposal.expiresAt.toISOString(),
      replayed,
      instructions:
        'Ask the user to open the confirmation link and approve the entry in OFeed within 15 minutes. The entry is created only after that approval.',
    };
  },
});

export const getOperationStatus = defineTool({
  name: 'get_operation_status',
  title: 'Get operation status',
  description:
    'Status of an operation waiting for the user approval: PENDING, EXECUTED, REJECTED, EXPIRED, INVALIDATED or FAILED.',
  risk: 'R1',
  category: 'read',
  scopes: ['entries:read'],
  weight: 1,
  input: z.object({ proposalId: uuidSchema }),
  output: z.object({
    proposalId: z.string(),
    kind: z.string(),
    status: z.string(),
    errorCode: z.string().nullable(),
    entryId: z.string().nullable(),
    expiresAt: z.string(),
  }),
  async handler(ctx, input) {
    const proposal = await getProposalForUser(
      ctx.db,
      ctx.principal.userId,
      input.proposalId,
      ctx.now,
    );
    return {
      proposalId: proposal.id,
      kind: proposal.kind,
      status: proposal.status,
      errorCode: proposal.errorCode,
      entryId: proposal.status === 'EXECUTED' ? proposal.resultRef : null,
      expiresAt: proposal.expiresAt.toISOString(),
    };
  },
});

const entrySummarySchema = z.object({
  entryId: z.string(),
  eventId: z.string(),
  eventName: z.string(),
  eventDate: z.string(),
  status: z.string(),
  paid: z.boolean(),
  total: z.number(),
  currency: z.string(),
  competitors: z.number(),
  createdAt: z.string(),
});

export const getMyEntries = defineTool({
  name: 'get_my_entries',
  title: 'Get my entries',
  description: 'Entry orders the user created in OFeed, newest first.',
  risk: 'R1',
  category: 'read',
  scopes: ['entries:read'],
  weight: 1,
  input: z.object({ limit: limitSchema(50, 20), upcomingOnly: z.boolean().default(false) }),
  output: z.object({ entries: z.array(entrySummarySchema) }),
  async handler(ctx, input) {
    const rows = await ctx.db.entry.findMany({
      where: {
        userId: ctx.principal.userId,
        ...(input.upcomingOnly
          ? { event: { date: { gte: new Date(ctx.now.getTime() - 86_400_000) } } }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: input.limit,
      select: {
        id: true,
        status: true,
        paid: true,
        totalAmount: true,
        currency: true,
        createdAt: true,
        event: { select: { id: true, name: true, date: true } },
        _count: { select: { items: true } },
      },
    });
    return {
      entries: rows.map((row) => ({
        entryId: row.id,
        eventId: row.event.id,
        eventName: row.event.name,
        eventDate: row.event.date.toISOString(),
        status: row.status,
        paid: row.paid,
        total: row.totalAmount.toNumber(),
        currency: row.currency,
        competitors: row._count.items,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  },
});

export const getMyEntryDetail = defineTool({
  name: 'get_my_entry_detail',
  title: 'Get my entry detail',
  description:
    'One entry order of the user: competitors, classes, start times, status, payment status and, with the payments:read permission, payment instructions.',
  risk: 'R1',
  category: 'read',
  scopes: ['entries:read'],
  weight: 2,
  input: z.object({
    entryId: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/),
  }),
  output: entrySummarySchema.extend({
    paymentMethod: z.string().nullable(),
    paymentDueAt: z.string().nullable(),
    items: z.array(
      z.object({
        name: z.string(),
        className: z.string().nullable(),
        card: z.number().nullable(),
        cardRental: z.boolean(),
        startTime: z.string().nullable(),
        fee: z.number(),
      }),
    ),
    payment: z
      .object({
        method: z.string(),
        amount: z.number(),
        currency: z.string(),
        reference: z.string(),
        iban: z.string().nullable(),
        accountName: z.string().nullable(),
        qrPayload: z.string().nullable(),
        detailUrl: z.string(),
      })
      .nullable(),
  }),
  async handler(ctx, input) {
    const row = await ctx.db.entry.findFirst({
      where: { id: input.entryId, userId: ctx.principal.userId },
      select: {
        id: true,
        status: true,
        paid: true,
        totalAmount: true,
        currency: true,
        createdAt: true,
        paymentMethod: true,
        paymentDueAt: true,
        paymentReference: true,
        contactFirstname: true,
        contactLastname: true,
        event: {
          select: {
            id: true,
            name: true,
            date: true,
            bankAccountIban: true,
            bankAccountName: true,
          },
        },
        items: {
          orderBy: { id: 'asc' },
          select: {
            firstname: true,
            lastname: true,
            card: true,
            cardRental: true,
            startTime: true,
            fee: true,
            cardRentalFee: true,
            class: { select: { name: true } },
          },
        },
      },
    });
    if (!row) throw notFound('Entry order');
    const total = row.totalAmount.toNumber();
    const owes =
      !row.paid &&
      total > 0 &&
      (row.status === 'RECEIVED' || row.status === 'APPROVED' || row.status === 'PROCESSED');
    let payment = null;
    if (owes && ctx.hasScope('payments:read') && row.paymentMethod) {
      const qr =
        row.paymentMethod === 'QR_PAYMENT' && row.event.bankAccountIban
          ? createQrPaymentInstruction({
              bankAccountIban: row.event.bankAccountIban,
              bankAccountName: row.event.bankAccountName,
              amount: total,
              currency: row.currency,
              paymentReference: row.paymentReference,
              message: `OFeed QR payment - ${row.contactLastname} ${row.contactFirstname}`,
            })
          : null;
      payment = {
        method: row.paymentMethod,
        amount: total,
        currency: row.currency,
        reference: row.paymentReference,
        iban: row.paymentMethod === 'QR_PAYMENT' ? row.event.bankAccountIban : null,
        accountName: row.paymentMethod === 'QR_PAYMENT' ? row.event.bankAccountName : null,
        qrPayload: qr?.payload ?? null,
        detailUrl: `${env.CLIENT_APP_URL.replace(/\/$/, '')}/events/${encodeURIComponent(row.event.id)}/entries/${encodeURIComponent(row.id)}`,
      };
    }
    return {
      entryId: row.id,
      eventId: row.event.id,
      eventName: row.event.name,
      eventDate: row.event.date.toISOString(),
      status: row.status,
      paid: row.paid,
      total,
      currency: row.currency,
      competitors: row.items.length,
      createdAt: row.createdAt.toISOString(),
      paymentMethod: row.paymentMethod,
      paymentDueAt: iso(row.paymentDueAt),
      items: row.items.map((item) => ({
        name: `${item.firstname} ${item.lastname}`,
        className: item.class?.name ?? null,
        card: item.card,
        cardRental: item.cardRental,
        startTime: iso(item.startTime),
        fee: item.fee.toNumber() + (item.cardRentalFee?.toNumber() ?? 0),
      })),
      payment,
    };
  },
});

export const requestEntryCancellation = defineTool({
  name: 'request_entry_cancellation',
  title: 'Request entry cancellation',
  description:
    "Prepares the cancellation of one of the user's entry orders. Nothing changes until the user approves it via the confirmationUrl in OFeed. Refunds are not automatic and follow the organizer's conditions.",
  risk: 'R4',
  category: 'write',
  scopes: ['entries:cancel'],
  feature: 'registration',
  weight: 5,
  input: z.object({
    entryId: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: proposalOutput,
  async handler(ctx, input) {
    const { proposal, replayed } = await proposeEntryCancellation(
      ctx.db,
      {
        userId: ctx.principal.userId,
        clientRowId: ctx.principal.clientRowId,
        grantId: ctx.principal.grantId,
      },
      input,
      ctx.now,
    );
    if (proposal.kind !== 'ENTRY_ORDER_CANCEL') {
      throw new McpToolError(
        'CONFLICT',
        'This idempotency key was already used for a different operation.',
      );
    }
    return {
      proposalId: proposal.id,
      status: proposal.status,
      confirmationUrl: approvalUrl(proposal.id),
      expiresAt: proposal.expiresAt.toISOString(),
      replayed,
      instructions:
        'Ask the user to open the confirmation link and approve the cancellation in OFeed within 15 minutes.',
    };
  },
});

export const registrationTools = [
  getEventEntryOptions,
  getAvailableStartSlots,
  createEntryDraftTool,
  updateEntryDraftTool,
  previewEntryOrder,
  submitEntryOrder,
  getOperationStatus,
  getMyEntries,
  getMyEntryDetail,
  requestEntryCancellation,
];
