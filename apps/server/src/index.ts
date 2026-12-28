import { startLiveBus, stopLiveBus } from './modules/live-status/live-status.bus.js';
import { startNotificationWorker } from './modules/notifications/notifications.worker.js';
import { startLiveMaintenance } from './modules/live-status/live-status.worker.js';
import { startYarocWorker } from './modules/yaroc/yaroc.worker.js';
import { startEntryExpiry } from './modules/entry/entry-expiry.js';
import { reloadAccessKeys } from './modules/auth/access-token.js';
import { startSessionCleanup } from './modules/auth/session-cleanup.js';
import { serve } from '@hono/node-server';
import type { Server as HttpServer } from 'node:http';

import { env } from './config/index.js';
import prisma from './db/prisma.js';
import { attachGraphQLWebSocketServer } from './graphql/server.js';
import { createGracefulShutdown } from './lib/graceful-shutdown.js';
import { logger } from './lib/logging.js';

import { startIdempotencyCleanup } from './modules/idempotency/idempotency-cleanup.js';
import { startBankSyncLogCleanup } from './modules/bank/bank-sync-log-cleanup.js';
import { startBankPushDelivery } from './modules/bank/bank-push-delivery.js';
import { createExpoPushSender } from './modules/bank/expo-push.js';
import { startEventIntegrationWorker } from './modules/event-integration/event-integration.worker.js';
import { uploadToOResults } from './modules/event-integration/oresults.client.js';
import { startReactionsCleanup } from './modules/reactions/reactions-cleanup.js';
import { startRegistrationRefresh } from './modules/registration/registration-refresh.js';

import app from './app.js';
import { startSharedRedis, stopSharedRedis } from './lib/redis.js';
import { startMcpPolicySubscription } from './modules/mcp/mcp-policy.service.js';
import { startMcpRetentionWorker, startMcpUsageWorkers } from './modules/mcp/mcp-usage.service.js';

void startLiveBus(env.REDIS_URL);
// Shared Redis for MCP limits, quotas and policy invalidation (ADR 0039).
let stopMcpPolicySubscription: () => void = () => undefined;
const stopMcpUsageWorkers = env.MCP_ENABLED
  ? startMcpUsageWorkers(prisma, (error) => logger.error('MCP usage worker failed', { error }))
  : startMcpRetentionWorker(prisma, (error) => logger.error('MCP retention failed', { error }));
if (env.MCP_ENABLED && env.REDIS_URL) {
  startSharedRedis(env.REDIS_URL);
  void startMcpPolicySubscription()
    .then((stop) => {
      stopMcpPolicySubscription = stop;
    })
    .catch((error: unknown) => logger.error('Shared Redis start failed', { error }));
}
const stopNotificationWorker = startNotificationWorker(prisma, (error) =>
  logger.error('Notification worker failed', { error }),
);
const stopLiveMaintenance = startLiveMaintenance(prisma, (error) =>
  logger.error('Live maintenance failed', { error }),
);
const stopYarocWorker = startYarocWorker(prisma, (error) =>
  logger.error('YAROC worker failed', { error }),
);
reloadAccessKeys();
const accessKeyTimer = setInterval(reloadAccessKeys, 5000);
accessKeyTimer.unref();
const stopSessionCleanup = startSessionCleanup(prisma, () =>
  logger.error('Session cleanup failed'),
);
const stopEntryExpiry = startEntryExpiry(prisma, (error) =>
  logger.error('Entry expiry failed', { error }),
);
const server = serve(
  {
    fetch: app.fetch,
    port: env.PORT,
  },
  (info) => {
    logger.info(`Server is running on http://localhost:${info.port}`);
  },
);

const httpServer = server as unknown as HttpServer;
const stopIdempotencyCleanup = startIdempotencyCleanup(prisma, (error) => {
  logger.error('Idempotency response cleanup failed', { error });
});
const stopBankSyncLogCleanup = startBankSyncLogCleanup(prisma, (error) => {
  logger.error('Bank sync log cleanup failed', { error });
});
const stopBankPushDelivery = startBankPushDelivery(
  prisma,
  createExpoPushSender(env.EXPO_ACCESS_TOKEN || undefined),
  (error) => logger.error('Bank push delivery failed', { error }),
);
const stopReactionsCleanup = startReactionsCleanup(prisma, (error) =>
  logger.error('Reactions cleanup failed', { error }),
);
const stopRegistrationRefresh = startRegistrationRefresh(prisma, (error) =>
  logger.error('Registration refresh failed', { error }),
);
const stopEventIntegrations = startEventIntegrationWorker(prisma, uploadToOResults, (error) =>
  logger.error('Event integration upload failed', { error }),
);
const disposeGraphQLWebSocket = attachGraphQLWebSocketServer(httpServer);
const gracefulShutdown = createGracefulShutdown({
  server: httpServer,
  disposeGraphQLWebSocket: async () => {
    await stopLiveMaintenance();
    await stopNotificationWorker();
    await stopYarocWorker();
    await stopLiveBus();
    clearInterval(accessKeyTimer);
    await stopSessionCleanup();
    await stopEntryExpiry();
    await stopIdempotencyCleanup();
    await stopBankSyncLogCleanup();
    await stopBankPushDelivery();
    await stopReactionsCleanup();
    await stopRegistrationRefresh();
    await stopEventIntegrations();
    await stopMcpUsageWorkers();
    stopMcpPolicySubscription();
    await stopSharedRedis();
    await disposeGraphQLWebSocket();
  },
  prisma,
  logger,
});

gracefulShutdown.registerSignalHandlers();
