import { builder } from '../../graphql/builder.js';
import type { AuthzAuthContext } from '../../utils/authz.js';
import type { DraftQuote } from './entry-draft.service.js';
import {
  approveProposal,
  proposalView,
  rejectProposal,
  type ProposalDecision,
} from './operation-proposal.service.js';

type View = Awaited<ReturnType<typeof proposalView>>;

const QuoteItemRef = builder
  .objectRef<DraftQuote['items'][number]>('OperationProposalItem')
  .implement({
    fields: (t) => ({
      index: t.exposeInt('index'),
      classId: t.exposeInt('classId'),
      className: t.exposeString('className', { nullable: true }),
      name: t.exposeString('name'),
      fee: t.exposeFloat('fee'),
      cardRentalFee: t.exposeFloat('cardRentalFee', { nullable: true }),
      startTime: t.exposeString('startTime', { nullable: true }),
    }),
  });

const ProblemRef = builder
  .objectRef<DraftQuote['problems'][number]>('OperationProposalProblem')
  .implement({
    fields: (t) => ({ code: t.exposeString('code'), message: t.exposeString('message') }),
  });

const ProposalRef = builder.objectRef<View>('OperationProposal').implement({
  fields: (t) => ({
    id: t.id({ resolve: (view) => view.proposal.id }),
    kind: t.string({ resolve: (view) => view.proposal.kind }),
    status: t.string({ resolve: (view) => view.proposal.status }),
    errorCode: t.string({ nullable: true, resolve: (view) => view.proposal.errorCode }),
    resultRef: t.string({ nullable: true, resolve: (view) => view.proposal.resultRef }),
    expiresAt: t.string({ resolve: (view) => view.proposal.expiresAt.toISOString() }),
    createdAt: t.string({ resolve: (view) => view.proposal.createdAt.toISOString() }),
    clientName: t.string({ nullable: true, resolve: (view) => view.client?.name ?? null }),
    eventId: t.string({ resolve: (view) => view.proposal.eventId }),
    eventName: t.string({ nullable: true, resolve: (view) => view.event?.name ?? null }),
    eventDate: t.string({
      nullable: true,
      resolve: (view) => view.event?.date.toISOString() ?? null,
    }),
    eventLocation: t.string({ nullable: true, resolve: (view) => view.event?.location ?? null }),
    contactEmail: t.string({ nullable: true, resolve: (view) => view.order?.contactEmail ?? null }),
    contactName: t.string({
      nullable: true,
      resolve: (view) =>
        view.order ? `${view.order.contactFirstname} ${view.order.contactLastname}` : null,
    }),
    paymentMethod: t.string({
      nullable: true,
      resolve: (view) => view.order?.paymentMethod ?? null,
    }),
    cards: t.field({
      type: ['Int'],
      nullable: { list: false, items: true },
      resolve: (view) => view.order?.items.map((item) => item.card ?? null) ?? [],
    }),
    valid: t.boolean({ resolve: (view) => (view.quote ? view.quote.valid : true) }),
    problems: t.field({ type: [ProblemRef], resolve: (view) => view.quote?.problems ?? [] }),
    items: t.field({ type: [QuoteItemRef], resolve: (view) => view.quote?.items ?? [] }),
    currency: t.string({
      nullable: true,
      resolve: (view) => view.quote?.currency ?? view.cancellation?.currency ?? null,
    }),
    subtotal: t.float({ nullable: true, resolve: (view) => view.quote?.subtotal ?? null }),
    discount: t.float({ nullable: true, resolve: (view) => view.quote?.discount ?? null }),
    total: t.float({
      nullable: true,
      resolve: (view) => view.quote?.total ?? view.cancellation?.total ?? null,
    }),
    cancelEntryId: t.string({
      nullable: true,
      resolve: (view) => view.cancellation?.entryId ?? null,
    }),
    cancelEntryPaid: t.boolean({
      nullable: true,
      resolve: (view) => view.cancellation?.paid ?? null,
    }),
  }),
});

const DecisionRef = builder.objectRef<ProposalDecision>('OperationProposalDecision').implement({
  fields: (t) => ({
    status: t.string({ resolve: (decision) => decision.status }),
    resultRef: t.string({
      nullable: true,
      resolve: (decision) => ('resultRef' in decision ? decision.resultRef : null),
    }),
    errorCode: t.string({
      nullable: true,
      resolve: (decision) => ('errorCode' in decision ? decision.errorCode : null),
    }),
  }),
});

const asAuth = (auth: unknown) => auth as AuthzAuthContext;

builder.queryField('operationProposal', (t) =>
  t.field({
    type: ProposalRef,
    args: { id: t.arg.id({ required: true }) },
    resolve: (_, args, ctx) => proposalView(ctx.prisma, asAuth(ctx.auth), String(args.id)),
  }),
);

builder.mutationFields((t) => ({
  approveOperationProposal: t.field({
    type: DecisionRef,
    args: { id: t.arg.id({ required: true }) },
    resolve: (_, args, ctx) => approveProposal(ctx.prisma, asAuth(ctx.auth), String(args.id)),
  }),
  rejectOperationProposal: t.field({
    type: DecisionRef,
    args: { id: t.arg.id({ required: true }) },
    resolve: (_, args, ctx) => rejectProposal(ctx.prisma, asAuth(ctx.auth), String(args.id)),
  }),
}));
