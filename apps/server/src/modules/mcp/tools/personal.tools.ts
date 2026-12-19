import { z } from 'zod';
import type { GraphQLAuthContext } from '../../../graphql/context.types.js';
import { listAthleteFollows } from '../../favorites/athlete-follows.service.js';
import { setCompetitorFavorite } from '../../favorites/favorites.service.js';
import { defineTool, type McpToolContext } from '../mcp-tool.js';
import {
  competitorIdSchema,
  eventIdSchema,
  eventUrl,
  eventVisibility,
  fullName,
  iso,
} from './common.js';

const delegatedGraphQLAuth = (ctx: McpToolContext): GraphQLAuthContext => ({
  isAuthenticated: true,
  type: 'jwt',
  userId: ctx.principal.userId,
});

export const getMyProfile = defineTool({
  name: 'get_my_profile',
  title: 'Get my profile',
  description: 'Name, club and saved SI/timing cards of the signed-in OFeed user.',
  risk: 'R1',
  category: 'read',
  scopes: ['profile:read'],
  weight: 1,
  input: z.object({}),
  output: z.object({
    firstname: z.string(),
    lastname: z.string(),
    club: z.string().nullable(),
    cards: z.array(
      z.object({ sport: z.string(), type: z.string(), number: z.string(), isDefault: z.boolean() }),
    ),
  }),
  async handler(ctx) {
    const user = await ctx.db.user.findFirst({
      where: { id: ctx.principal.userId, deletedAt: null },
      select: {
        firstname: true,
        lastname: true,
        organisation: true,
        userCards: {
          orderBy: [{ isDefault: 'desc' }, { id: 'asc' }],
          take: 20,
          select: {
            type: true,
            cardNumber: true,
            isDefault: true,
            sport: { select: { name: true } },
          },
        },
      },
    });
    if (!user) throw new Error('Delegated user disappeared');
    // E-mail, emergency contact and identities are deliberately not exposed to connectors.
    return {
      firstname: user.firstname,
      lastname: user.lastname,
      club: user.organisation,
      cards: user.userCards.map((card) => ({
        sport: card.sport.name,
        type: card.type,
        number: card.cardNumber,
        isDefault: card.isDefault,
      })),
    };
  },
});

export const getMyUpcomingEvents = defineTool({
  name: 'get_my_upcoming_events',
  title: 'Get my upcoming events',
  description: 'Upcoming published events the user has an active entry order for.',
  risk: 'R1',
  category: 'read',
  scopes: ['personal:read'],
  weight: 1,
  input: z.object({}),
  output: z.object({
    events: z.array(
      z.object({
        eventId: z.string(),
        name: z.string(),
        date: z.string(),
        location: z.string().nullable(),
        entryStatus: z.string(),
        url: z.string(),
      }),
    ),
  }),
  async handler(ctx) {
    const entries = await ctx.db.entry.findMany({
      where: {
        userId: ctx.principal.userId,
        status: { in: ['RECEIVED', 'APPROVED', 'PROCESSED'] },
        event: { published: true, date: { gte: new Date(ctx.now.getTime() - 86_400_000) } },
      },
      orderBy: [{ event: { date: 'asc' } }, { createdAt: 'asc' }],
      take: 50,
      select: {
        status: true,
        event: { select: { id: true, name: true, date: true, location: true } },
      },
    });
    const seen = new Set<string>();
    const events = [];
    for (const entry of entries) {
      if (seen.has(entry.event.id)) continue;
      seen.add(entry.event.id);
      events.push({
        eventId: entry.event.id,
        name: entry.event.name,
        date: entry.event.date.toISOString(),
        location: entry.event.location,
        entryStatus: entry.status,
        url: eventUrl(entry.event.id),
      });
    }
    return { events };
  },
});

export const getMyFavorites = defineTool({
  name: 'get_my_favorites',
  title: 'Get my favorites',
  description:
    'Athletes the user follows across events, and favorite competitors in one event when eventId is given.',
  risk: 'R1',
  category: 'read',
  scopes: ['personal:read'],
  weight: 1,
  input: z.object({ eventId: eventIdSchema.optional() }),
  output: z.object({
    followedAthletes: z.array(
      z.object({ registration: z.string(), name: z.string().nullable(), paused: z.boolean() }),
    ),
    eventFavorites: z
      .array(z.object({ competitorId: z.number(), name: z.string(), className: z.string() }))
      .nullable(),
  }),
  async handler(ctx, input) {
    const follows = await listAthleteFollows(ctx.db, delegatedGraphQLAuth(ctx));
    let eventFavorites = null;
    if (input.eventId) {
      await eventVisibility(ctx, input.eventId);
      const rows = await ctx.db.competitorFavorite.findMany({
        where: { userId: ctx.principal.userId, competitor: { class: { eventId: input.eventId } } },
        take: 100,
        select: {
          competitor: {
            select: {
              id: true,
              firstname: true,
              lastname: true,
              class: { select: { name: true } },
            },
          },
        },
      });
      eventFavorites = rows.map((row) => ({
        competitorId: row.competitor.id,
        name: fullName(row.competitor),
        className: row.competitor.class.name,
      }));
    }
    return {
      followedAthletes: follows.slice(0, 100).map((follow) => ({
        registration: follow.registration,
        name: follow.displayName ?? null,
        paused: Boolean(follow.pausedAt),
      })),
      eventFavorites,
    };
  },
});

const favoriteInput = z.object({ eventId: eventIdSchema, competitorId: competitorIdSchema });
const favoriteOutput = z.object({
  competitorId: z.number(),
  favorite: z.boolean(),
  updatedAt: z.string(),
});

async function setFavorite(
  ctx: McpToolContext,
  eventId: string,
  competitorId: number,
  favorite: boolean,
) {
  // Visibility first: a connector without organizer:read never favorites inside unpublished events.
  await eventVisibility(ctx, eventId);
  await setCompetitorFavorite(ctx.db, delegatedGraphQLAuth(ctx), {
    eventId,
    competitorId,
    favorite,
  });
  return { competitorId, favorite, updatedAt: iso(ctx.now)! };
}

export const addFavoriteCompetitor = defineTool({
  name: 'add_favorite_competitor',
  title: 'Add favorite competitor',
  description:
    'Follow a competitor in an event (notifications about their start and result). Reversible.',
  risk: 'R2',
  category: 'write',
  scopes: ['personal:write'],
  feature: 'personalWrites',
  weight: 2,
  input: favoriteInput,
  output: favoriteOutput,
  handler: (ctx, input) => setFavorite(ctx, input.eventId, input.competitorId, true),
});

export const removeFavoriteCompetitor = defineTool({
  name: 'remove_favorite_competitor',
  title: 'Remove favorite competitor',
  description: 'Stop following a competitor in an event.',
  risk: 'R2',
  category: 'write',
  scopes: ['personal:write'],
  feature: 'personalWrites',
  weight: 2,
  input: favoriteInput,
  output: favoriteOutput,
  handler: (ctx, input) => setFavorite(ctx, input.eventId, input.competitorId, false),
});

export const personalTools = [
  getMyProfile,
  getMyUpcomingEvents,
  getMyFavorites,
  addFavoriteCompetitor,
  removeFavoriteCompetitor,
];
