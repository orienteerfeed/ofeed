import { idempotentCreate } from '../idempotency/create-idempotency.js';
import { z } from '@hono/zod-openapi';

import prisma from '../../utils/context.js';
import { formatUtcDateTimeRfc3339, normalizeUtcTimeString } from '../../utils/time.js';
import { getPublicObject } from '../../lib/storage/s3.js';
import { error, success, validation } from '../../utils/responseApi.js';
import { isRelayDiscipline } from '../../utils/relay.js';
import { calculateCzechRankingPointsForEvent } from '../../utils/czech-ranking.js';
import { getErrorDetails, logEndpoint } from '../../lib/http/endpoint-logger.js';
import { parseJsonObjectSafe } from '../../lib/http/body-parser.js';
import {
  toValidationIssues as zodToValidationIssues,
  toValidationMessage,
} from '../../lib/validation/zod.js';

import { ConflictError, NotFoundError, ValidationError } from '../../exceptions/index.js';
import { getJwtNumericUserId } from '../../middlewares/require-jwt.js';
import { isAuthzError } from '../../utils/authz.js';

import { validateEventConnection } from './event.connection.service.js';
import { listEventEntryAvailability } from '../start-slot-vacancy/start-slot-vacancy.service.js';
import { createEntryOrder, getEventEntryStats } from '../entry/entry.service.js';
import { createEntryOrderBodySchema } from '../entry/entry.schema.js';
import { listAvailableEventPaymentMethods } from './event-payment-methods.service.js';
import { getEventCompetitorDetail, getEventSlugAvailability } from './event.service.js';
import { flattenOrganisation, organisationSelect } from './organisation.helpers.js';
import {
  eventSlugAvailabilityQuerySchema,
  eventConnectionCheckBodySchema,
  eventCompetitorExternalParamsSchema,
  eventCompetitorParamsSchema,
  eventIdParamsSchema,
} from './event.schema.js';

function responseValidationIssues(issues: z.ZodIssue[]) {
  return validation(zodToValidationIssues(issues));
}

function responseValidationString(issues: z.ZodIssue[]) {
  return validation(toValidationMessage(issues));
}

function serializeEventDateForResponse(date: Date) {
  return formatUtcDateTimeRfc3339(date) ?? date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function ageToRestClass<T extends { minAge: number | null; maxAge: number | null }>(
  cls: T,
  refYear: number,
): Omit<T, 'minAge' | 'maxAge'> & { birthYearFrom: number | null; birthYearTo: number | null } {
  const { minAge, maxAge, ...rest } = cls;
  return {
    ...rest,
    birthYearFrom: maxAge !== null ? refYear - maxAge : null,
    birthYearTo: minAge !== null ? refYear - minAge : null,
  };
}

export function registerPublicEventRoutes(router) {
  const eventCompetitorsQuerySchema = z.object({
    class: z.string().regex(/^\d+$/).optional(),
    lastUpdate: z.string().datetime({ offset: true }).optional(),
  });

  router.get('/slug-availability', async (c) => {
    const parsedQuery = eventSlugAvailabilityQuerySchema.safeParse(c.req.query());

    if (!parsedQuery.success) {
      return c.json(responseValidationIssues(parsedQuery.error.issues), 422);
    }

    try {
      const availability = await getEventSlugAvailability(
        prisma as never,
        parsedQuery.data.slug,
        parsedQuery.data.eventId,
      );

      return c.json(success('OK', { data: availability }, 200), 200);
    } catch (err) {
      logEndpoint(c, 'error', 'Event slug availability query failed', getErrorDetails(err));
      return c.json(error('Failed to validate event slug', 500), 500);
    }
  });

  router.get('/:eventId/image', async (c) => {
    const parsedParams = eventIdParamsSchema.safeParse(c.req.param());

    if (!parsedParams.success) {
      return c.json(responseValidationString(parsedParams.error.issues), 422);
    }

    const { eventId } = parsedParams.data;

    try {
      const event = await prisma.event.findUnique({
        where: { id: eventId },
        select: { featuredImageKey: true },
      });

      if (!event || !event.featuredImageKey) {
        return c.json(error('Image not found', 404), 404);
      }

      const s3Object = await getPublicObject(event.featuredImageKey);
      if (!s3Object?.Body) {
        return c.json(error('Image not found', 404), 404);
      }

      const headers = new Headers();

      if (s3Object.ContentType) {
        headers.set('Content-Type', s3Object.ContentType);
      }
      if (s3Object.ContentLength) {
        headers.set('Content-Length', String(s3Object.ContentLength));
      }
      headers.set('Cache-Control', 'public, max-age=3600');

      return new Response(s3Object.Body as BodyInit, {
        status: 200,
        headers,
      });
    } catch (err) {
      logEndpoint(c, 'error', 'Public event image stream failed', {
        eventId,
        ...getErrorDetails(err),
      });
      return c.json(error('Failed to load image', 500), 500);
    }
  });

  router.get('/', async (c) => {
    let dbResponse;
    try {
      dbResponse = await prisma.event.findMany({
        where: { published: true },
        select: {
          id: true,
          slug: true,
          name: true,
          organizer: true,
          date: true,
          location: true,
          country: true,
          discipline: true,
          published: true,
        },
      });
    } catch (err: any) {
      logEndpoint(c, 'error', 'Public event list query failed', getErrorDetails(err));
      return c.json(error(`Database error${err.message}`, 500), 500);
    } finally {
      return c.json(
        success(
          'OK',
          {
            data:
              dbResponse?.map((event) => ({
                ...event,
                relay: isRelayDiscipline(event.discipline),
                date: serializeEventDateForResponse(event.date),
              })) ?? [],
          },
          200,
        ),
        200,
      );
    }
  });

  router.post('/:eventId/connection-check', async (c) => {
    const parsedParams = eventIdParamsSchema.safeParse(c.req.param());
    const rawBody = await parseJsonObjectSafe(c);
    const parsedBody = eventConnectionCheckBodySchema.safeParse(rawBody);

    if (!parsedParams.success || !parsedBody.success) {
      const issues: z.ZodIssue[] = [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedBody.success ? [] : parsedBody.error.issues),
      ];
      return c.json(responseValidationIssues(issues), 422);
    }

    const { eventId } = parsedParams.data;

    try {
      const result = await validateEventConnection(
        prisma as never,
        eventId,
        c.get('authContext'),
        parsedBody.data,
      );

      return c.json(success('OK', { data: result }, 200), 200);
    } catch (err) {
      logEndpoint(c, 'error', 'Event connection check failed', {
        eventId,
        ...getErrorDetails(err),
      });
      return c.json(error('Failed to validate event connection', 500), 500);
    }
  });

  router.get('/:eventId', async (c) => {
    const parsedParams = eventIdParamsSchema.safeParse(c.req.param());
    if (!parsedParams.success) {
      return c.json(responseValidationIssues(parsedParams.error.issues), 422);
    }

    const { eventId } = parsedParams.data;

    let dbResponse;
    try {
      dbResponse = await prisma.event.findUnique({
        where: { id: eventId },
        select: {
          id: true,
          slug: true,
          name: true,
          date: true,
          timezone: true,
          location: true,
          latitude: true,
          longitude: true,
          country: true,
          organizer: true,
          discipline: true,
          ranking: true,
          coefRanking: true,
          sport: true,
          timingPrecision: true,
          defaultStartMode: true,
          classes: {
            include: { _count: { select: { competitors: true, teams: true } } },
          },
        },
      });
    } catch (err: any) {
      logEndpoint(c, 'error', 'Public event detail query failed', {
        eventId,
        ...getErrorDetails(err),
      });
      return c.json(
        error(`Event with ID ${eventId} does not exist in the database${err.message}`, 500),
        500,
      );
    }

    if (!dbResponse) {
      return c.json(
        validation(`Event with ID ${eventId} does not exist in the database`, 422),
        422,
      );
    }

    const { id, name, date, timezone, location, discipline, ...restData } = dbResponse;
    const { classes: rawClasses, ...restWithoutClasses } = restData;
    const refYear = new Date().getFullYear();
    const classes = (rawClasses ?? []).map((cls) => {
      const { _count, ...classRest } = cls;
      return {
        ...ageToRestClass(classRest, refYear),
        competitorsCount: _count.competitors,
        teamsCount: _count.teams,
      };
    });
    return c.json(
      success(
        'OK',
        {
          data: {
            id,
            name,
            date: serializeEventDateForResponse(date),
            timezone,
            zeroTime: normalizeUtcTimeString(date),
            location,
            discipline,
            relay: isRelayDiscipline(discipline),
            ...restWithoutClasses,
            // Deprecated: derived from timingPrecision for existing API consumers.
            hundredthPrecision: restWithoutClasses.timingPrecision === 'HUNDREDTHS',
            classes,
          },
        },
        200,
      ),
      200,
    );
  });

  router.get('/:eventId/competitors', async (c) => {
    const parsedParams = eventIdParamsSchema.safeParse(c.req.param());
    const parsedQuery = eventCompetitorsQuerySchema.safeParse(c.req.query());

    if (!parsedParams.success || !parsedQuery.success) {
      const issues: z.ZodIssue[] = [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedQuery.success ? [] : parsedQuery.error.issues),
      ];
      return c.json(responseValidationIssues(issues), 422);
    }

    const { eventId } = parsedParams.data;
    const { lastUpdate } = parsedQuery.data;
    const classes = parsedQuery.data.class;

    let dbResponseEvent;
    try {
      dbResponseEvent = await prisma.event.findUnique({
        where: { id: eventId },
        select: {
          id: true,
          discipline: true,
        },
      });
    } catch (err: any) {
      logEndpoint(c, 'error', 'Public competitors event lookup failed', {
        eventId,
        ...getErrorDetails(err),
      });
      return c.json(
        error(`Event with ID ${eventId} does not exist in the database${err.message}`, 500),
        500,
      );
    }

    if (!dbResponseEvent) {
      return c.json(
        validation(`Event with ID ${eventId} does not exist in the database`, 422),
        422,
      );
    }

    let eventData;
    if (!isRelayDiscipline(dbResponseEvent.discipline)) {
      let dbIndividualResponse;
      try {
        dbIndividualResponse = await prisma.event.findUnique({
          where: { id: eventId },
          select: {
            name: true,
            classes: {
              select: {
                id: true,
                externalId: true,
                name: true,
                startName: true,
                length: true,
                climb: true,
                controlsCount: true,
                competitors: {
                  where: lastUpdate
                    ? {
                        updatedAt: {
                          gte: new Date(lastUpdate),
                        },
                      }
                    : undefined,
                  select: {
                    id: true,
                    lastname: true,
                    firstname: true,
                    organisationId: true,
                    organisation: { select: organisationSelect },
                    registration: true,
                    bibNumber: true,
                    license: true,
                    rankingPoints: true,
                    rankingReferenceValue: true,
                    card: true,
                    startTime: true,
                    finishTime: true,
                    time: true,
                    status: true,
                    lateStart: true,
                    note: true,
                    externalId: true,
                  },
                },
              },
              where: { id: classes && parseInt(classes, 10) },
            },
          },
        });
      } catch (err: any) {
        logEndpoint(c, 'error', 'Public individual competitors query failed', {
          eventId,
          ...getErrorDetails(err),
        });
        return c.json(error(`An error occurred: ${err.message}`, 500), 500);
      }
      if (dbIndividualResponse) {
        dbIndividualResponse.classes = dbIndividualResponse.classes.map((cls) => ({
          ...cls,
          competitors: cls.competitors.map((comp) => flattenOrganisation(comp) as typeof comp),
        }));
      }
      eventData = dbIndividualResponse;
    } else {
      let dbRelayResponse;
      try {
        dbRelayResponse = await prisma.event.findUnique({
          where: { id: eventId },
          select: {
            name: true,
            classes: {
              select: {
                id: true,
                externalId: true,
                name: true,
                startName: true,
                length: true,
                climb: true,
                controlsCount: true,
                teams: {
                  select: {
                    id: true,
                    name: true,
                    organisationId: true,
                    organisation: { select: organisationSelect },
                    bibNumber: true,
                    competitors: {
                      where: lastUpdate
                        ? {
                            updatedAt: {
                              gte: new Date(lastUpdate),
                            },
                          }
                        : undefined,
                      select: {
                        id: true,
                        leg: true,
                        lastname: true,
                        firstname: true,
                        registration: true,
                        license: true,
                        card: true,
                        startTime: true,
                        finishTime: true,
                        time: true,
                        status: true,
                        lateStart: true,
                        note: true,
                        externalId: true,
                      },
                    },
                  },
                },
              },
              where: { id: classes && parseInt(classes, 10) },
            },
          },
        });
      } catch (err: any) {
        logEndpoint(c, 'error', 'Public relay competitors query failed', {
          eventId,
          ...getErrorDetails(err),
        });
        return c.json(
          error(`Event with ID ${eventId} does not exist in the database${err.message}`, 500),
          500,
        );
      }

      const teamClassesResults = (dbRelayResponse?.classes ?? []).map((classesResponse) => {
        const teams = classesResponse.teams.map((team) => {
          const notAllInactiveCompetitors = !team.competitors.every(
            (competitor) => competitor.status === 'Inactive',
          );

          let status;
          if (notAllInactiveCompetitors) {
            status = team.competitors.some((competitor) => competitor.status !== 'OK')
              ? team.competitors.find(
                  (competitor) => competitor.status !== 'OK' || competitor.status !== 'Inactive',
                )?.status
              : 'OK';
          } else {
            status = 'Inactive';
          }

          const totalTime = team.competitors.reduce(
            (accumulator, currentValue) => accumulator + currentValue.time,
            0,
          );

          const competitors = team.competitors
            .sort((a, b) => a.leg - b.leg)
            .map((competitor) => ({
              ...competitor,
              bibNumber: `${team.bibNumber}.${competitor.leg}`,
            }));

          const flatTeam = flattenOrganisation(team) as typeof team & {
            organisation: string | null;
            shortName: string | null;
          };
          return {
            ...flatTeam,
            competitors,
            time: status === 'DidNotFinish' || status === 'OK' ? totalTime : 0,
            status,
          };
        });

        classesResponse.teams = teams;
        return {
          ...classesResponse,
          teamsCount: classesResponse.teams.length,
        };
      });

      eventData = { ...dbRelayResponse, classes: teamClassesResults };
    }

    return c.json(success('OK', { data: eventData }, 200), 200);
  });

  router.get('/:eventId/competitors/:competitorId', async (c) => {
    const parsedParams = eventCompetitorParamsSchema.safeParse(c.req.param());
    if (!parsedParams.success) {
      return c.json(responseValidationIssues(parsedParams.error.issues), 422);
    }

    const { eventId, competitorId } = parsedParams.data;

    let dbResponseEvent;
    try {
      dbResponseEvent = await prisma.event.findUnique({
        where: { id: eventId },
        select: {
          id: true,
          discipline: true,
        },
      });
    } catch (err: any) {
      logEndpoint(c, 'error', 'Public competitor detail event lookup failed', {
        eventId,
        competitorId,
        ...getErrorDetails(err),
      });
      return c.json(error(`An error occurred: ${err.message}`, 500), 500);
    }

    if (!dbResponseEvent) {
      return c.json(
        validation(`Event with ID ${eventId} does not exist in the database`, 422),
        422,
      );
    }

    const competitorData = await getEventCompetitorDetail(eventId, competitorId, dbResponseEvent);

    return c.json(success('OK', { data: competitorData }, 200), 200);
  });

  router.get('/:eventId/competitors/:competitorExternalId/external-id', async (c) => {
    const parsedParams = eventCompetitorExternalParamsSchema.safeParse(c.req.param());
    if (!parsedParams.success) {
      return c.json(responseValidationIssues(parsedParams.error.issues), 422);
    }

    const { eventId, competitorExternalId } = parsedParams.data;

    let dbResponseEvent;
    try {
      dbResponseEvent = await prisma.event.findUnique({
        where: { id: eventId },
        select: {
          id: true,
          discipline: true,
        },
      });
    } catch (err: any) {
      logEndpoint(c, 'error', 'Public external competitor event lookup failed', {
        eventId,
        competitorExternalId,
        ...getErrorDetails(err),
      });
      return c.json(error(`An error occurred: ${err.message}`, 500), 500);
    }

    if (!dbResponseEvent) {
      return c.json(
        validation(`Event with ID ${eventId} does not exist in the database`, 422),
        422,
      );
    }

    const dbCompetitorResponse = await prisma.competitor.findFirst({
      where: {
        class: { eventId },
        externalId: competitorExternalId,
      },
      select: {
        id: true,
      },
    });

    if (!dbCompetitorResponse) {
      return c.json(error('Competitor not found', 404), 404);
    }

    const competitorData = await getEventCompetitorDetail(
      eventId,
      dbCompetitorResponse.id,
      dbResponseEvent,
    );

    return c.json(success('OK', { data: competitorData }, 200), 200);
  });

  router.get('/:eventId/entry-availability', async (c) => {
    const parsedParams = eventIdParamsSchema.safeParse(c.req.param());
    if (!parsedParams.success) {
      return c.json(responseValidationIssues(parsedParams.error.issues), 422);
    }

    const { eventId } = parsedParams.data;

    try {
      const result = await listEventEntryAvailability(prisma as never, eventId);
      if (!result) {
        return c.json(
          validation(`Event with ID ${eventId} does not exist in the database`, 422),
          422,
        );
      }
      const refYear = new Date().getFullYear();
      const data = {
        ...result,
        classes: result.classes.map((cls) => ageToRestClass(cls, refYear)),
      };
      return c.json(success('OK', { data }, 200), 200);
    } catch (err) {
      logEndpoint(c, 'error', 'Entry availability query failed', {
        eventId,
        ...getErrorDetails(err),
      });
      return c.json(error('Failed to load entry availability', 500), 500);
    }
  });

  router.get('/:eventId/entry-stats', async (c) => {
    const parsedParams = eventIdParamsSchema.safeParse(c.req.param());
    if (!parsedParams.success) {
      return c.json(responseValidationIssues(parsedParams.error.issues), 422);
    }

    const { eventId } = parsedParams.data;

    try {
      const stats = await getEventEntryStats(prisma as never, eventId);
      return c.json(success('OK', { data: stats }, 200), 200);
    } catch (err) {
      logEndpoint(c, 'error', 'Entry stats query failed', {
        eventId,
        ...getErrorDetails(err),
      });
      return c.json(error('Failed to load entry stats', 500), 500);
    }
  });

  router.get('/:eventId/entry-payment-methods', async (c) => {
    const parsedParams = eventIdParamsSchema.safeParse(c.req.param());
    if (!parsedParams.success) {
      return c.json(responseValidationIssues(parsedParams.error.issues), 422);
    }

    const { eventId } = parsedParams.data;
    try {
      const paymentMethods = await listAvailableEventPaymentMethods(prisma as never, eventId);
      if (!paymentMethods) {
        return c.json(error('Event not found', 404), 404);
      }
      return c.json(success('OK', { data: paymentMethods }, 200), 200);
    } catch (err) {
      logEndpoint(c, 'error', 'Entry payment methods query failed', {
        eventId,
        ...getErrorDetails(err),
      });
      return c.json(error('Failed to load entry payment methods', 500), 500);
    }
  });

  router.post('/:eventId/entries', async (c) => {
    const parsedParams = eventIdParamsSchema.safeParse(c.req.param());
    if (!parsedParams.success) {
      return c.json(responseValidationIssues(parsedParams.error.issues), 422);
    }

    const body = await parseJsonObjectSafe(c);
    const parsedBody = createEntryOrderBodySchema.safeParse(body);
    if (!parsedBody.success) {
      return c.json(responseValidationIssues(parsedBody.error.issues), 422);
    }

    const { eventId } = parsedParams.data;

    return idempotentCreate(
      c,
      prisma as never,
      {
        eventId,
        userId: getJwtNumericUserId(c) ?? null,
        operation: 'entries',
        body: parsedBody.data,
      },
      async (transaction) => {
        try {
          const entryOrder = await createEntryOrder(
            transaction?.tx ?? (prisma as never),
            {
              eventId,
              userId: getJwtNumericUserId(c) ?? null,
              auth: c.get('authContext'),
              paymentLinkLanguage: c.req.header('accept-language'),
            },
            parsedBody.data,
            transaction,
          );
          return c.json(success('Entry order created', { data: entryOrder }, 201), 201);
        } catch (err) {
          if (isAuthzError(err)) {
            const status = err.statusCode === 404 ? 404 : err.statusCode === 401 ? 401 : 403;
            return c.json(error(err.message, status), status);
          }
          if (err instanceof ValidationError) {
            return c.json(validation(err.message, 422), 422);
          }
          if (err instanceof ConflictError) {
            return c.json(error(err.message, 409, err.errorCode), 409);
          }
          if (err instanceof NotFoundError) {
            return c.json(error(err.message, 404), 404);
          }
          logEndpoint(c, 'error', 'Entry order creation failed', {
            eventId,
            ...getErrorDetails(err),
          });
          return c.json(error('Failed to create entry order', 500), 500);
        }
      },
    );
  });

  router.post('/:eventId/czech-ranking', async (c) => {
    const parsedParams = eventIdParamsSchema.safeParse(c.req.param());
    if (!parsedParams.success) {
      return c.json(responseValidationIssues(parsedParams.error.issues), 422);
    }

    const { eventId } = parsedParams.data;
    await calculateCzechRankingPointsForEvent(eventId);

    return c.json(success('OK', { data: 'Calculate Czech ranking' }, 200), 200);
  });
}
