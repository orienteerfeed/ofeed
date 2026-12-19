import { GraphQLError } from 'graphql';
import { builder } from '../../graphql/builder.js';
import type { GraphQLAuthContext } from '../../graphql/context.types.js';
import { AuthzError } from '../../utils/authz.js';
import { readQuotaUsage } from '../mcp/mcp-limits.service.js';
import { getMcpSettings, getUserPolicy } from '../mcp/mcp-policy.service.js';
import {
  ConsentError,
  approveAuthorization,
  denyAuthorization,
  getConsentView,
  type ConsentView,
} from './connector-authorization.service.js';
import {
  listUserGrants,
  revokeAllUserGrants,
  revokeConnectorGrant,
} from './connector-grant.service.js';

/**
 * Consent and connected-application management. Only a first-party user
 * session may call these: event-password (eventBasic) sessions and connector
 * tokens are rejected, so a connector can never approve or extend itself.
 */
export function requireSessionUser(auth: GraphQLAuthContext | null | undefined): number {
  if (!auth?.isAuthenticated || auth.type !== 'jwt' || 'delegation' in auth) {
    throw new AuthzError('Sign in to OFeed first', 401);
  }
  const userId = Number(auth.userId);
  if (!Number.isSafeInteger(userId) || userId <= 0)
    throw new AuthzError('Sign in to OFeed first', 401);
  return userId;
}

const rethrowConsent = (error: unknown): never => {
  if (error instanceof ConsentError) {
    throw new GraphQLError(error.message, {
      extensions: {
        code: `CONSENT_${error.code}`,
        http: { status: error.code === 'NOT_FOUND' ? 404 : 409 },
      },
    });
  }
  throw error;
};

const ConsentClientRef = builder
  .objectRef<ConsentView['client']>('ConnectorConsentClient')
  .implement({
    fields: (t) => ({
      name: t.exposeString('name'),
      clientUri: t.exposeString('clientUri', { nullable: true }),
      logoUri: t.exposeString('logoUri', { nullable: true }),
      registrationType: t.exposeString('registrationType'),
      verified: t.exposeBoolean('verified'),
      redirectHost: t.exposeString('redirectHost'),
    }),
  });

const ConsentRef = builder.objectRef<ConsentView>('ConnectorAuthorizationRequest').implement({
  fields: (t) => ({
    requestId: t.exposeID('requestId'),
    client: t.field({ type: ConsentClientRef, resolve: (view) => view.client }),
    scopes: t.stringList({ resolve: (view) => view.scopes }),
    previouslyGrantedScopes: t.stringList({ resolve: (view) => view.previouslyGrantedScopes }),
    expiresAt: t.string({ resolve: (view) => view.expiresAt.toISOString() }),
  }),
});

const RedirectRef = builder
  .objectRef<{ redirectUrl: string }>('ConnectorAuthorizationDecision')
  .implement({ fields: (t) => ({ redirectUrl: t.exposeString('redirectUrl') }) });

type ConnectedApplication = Awaited<ReturnType<typeof listUserGrants>>[number];

const ConnectedApplicationRef = builder
  .objectRef<ConnectedApplication>('ConnectedApplication')
  .implement({
    fields: (t) => ({
      id: t.exposeID('id'),
      clientName: t.string({ resolve: (grant) => grant.client.name }),
      clientUri: t.string({ nullable: true, resolve: (grant) => grant.client.clientUri }),
      logoUri: t.string({ nullable: true, resolve: (grant) => grant.client.logoUri }),
      verified: t.boolean({ resolve: (grant) => grant.client.registrationType === 'PRE' }),
      disabled: t.boolean({ resolve: (grant) => grant.client.disabled }),
      scopes: t.stringList({ resolve: (grant) => grant.scopes }),
      createdAt: t.string({ resolve: (grant) => grant.createdAt.toISOString() }),
      lastUsedAt: t.string({
        nullable: true,
        resolve: (grant) => grant.lastUsedAt?.toISOString() ?? null,
      }),
    }),
  });

interface ConnectorUsageView {
  suspended: boolean;
  dayUnits: number | null;
  monthUnits: number | null;
  dayLimit: number;
  monthLimit: number;
  dayResetAt: string;
  monthResetAt: string;
}

const ConnectorUsageRef = builder.objectRef<ConnectorUsageView>('ConnectorUsage').implement({
  fields: (t) => ({
    suspended: t.exposeBoolean('suspended'),
    dayUnits: t.exposeInt('dayUnits', { nullable: true }),
    monthUnits: t.exposeInt('monthUnits', { nullable: true }),
    dayLimit: t.exposeInt('dayLimit'),
    monthLimit: t.exposeInt('monthLimit'),
    dayResetAt: t.exposeString('dayResetAt'),
    monthResetAt: t.exposeString('monthResetAt'),
  }),
});

builder.queryFields((t) => ({
  connectorAuthorizationRequest: t.field({
    type: ConsentRef,
    args: { requestId: t.arg.id({ required: true }) },
    resolve: async (_, args, ctx) => {
      const userId = requireSessionUser(ctx.auth);
      return getConsentView(ctx.prisma, userId, String(args.requestId)).catch(rethrowConsent);
    },
  }),
  myConnectedApplications: t.field({
    type: [ConnectedApplicationRef],
    resolve: (_, __, ctx) => listUserGrants(ctx.prisma, requireSessionUser(ctx.auth)),
  }),
  myConnectorUsage: t.field({
    type: ConnectorUsageRef,
    resolve: async (_, __, ctx) => {
      const userId = requireSessionUser(ctx.auth);
      const [settings, policy, usage] = await Promise.all([
        getMcpSettings(ctx.prisma),
        getUserPolicy(ctx.prisma, userId),
        readQuotaUsage(userId),
      ]);
      const now = Date.now();
      return {
        suspended: policy.suspended,
        dayUnits: usage?.day ?? null,
        monthUnits: usage?.month ?? null,
        dayLimit: policy.overrides.dailyUnits ?? settings.limits.dailyUnits,
        monthLimit: policy.overrides.monthlyUnits ?? settings.limits.monthlyUnits,
        dayResetAt: new Date(usage?.dayResetAt ?? now).toISOString(),
        monthResetAt: new Date(usage?.monthResetAt ?? now).toISOString(),
      };
    },
  }),
}));

builder.mutationFields((t) => ({
  approveConnectorAuthorization: t.field({
    type: RedirectRef,
    args: { requestId: t.arg.id({ required: true }) },
    resolve: async (_, args, ctx) => {
      const userId = requireSessionUser(ctx.auth);
      return approveAuthorization(ctx.prisma, userId, String(args.requestId)).catch(rethrowConsent);
    },
  }),
  denyConnectorAuthorization: t.field({
    type: RedirectRef,
    args: { requestId: t.arg.id({ required: true }) },
    resolve: async (_, args, ctx) => {
      const userId = requireSessionUser(ctx.auth);
      return denyAuthorization(ctx.prisma, userId, String(args.requestId)).catch(rethrowConsent);
    },
  }),
  revokeConnectedApplication: t.boolean({
    args: { id: t.arg.id({ required: true }) },
    resolve: async (_, args, ctx) => {
      const userId = requireSessionUser(ctx.auth);
      return revokeConnectorGrant(ctx.prisma, {
        grantId: String(args.id),
        by: 'USER',
        reason: 'user_revoked',
        actorId: userId,
        ownerUserId: userId,
      });
    },
  }),
  revokeAllConnectedApplications: t.int({
    resolve: async (_, __, ctx) => {
      const userId = requireSessionUser(ctx.auth);
      return revokeAllUserGrants(ctx.prisma, {
        userId,
        by: 'USER',
        reason: 'user_revoked_all',
        actorId: userId,
      });
    },
  }),
}));
