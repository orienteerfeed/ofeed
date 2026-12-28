import { createClient } from 'redis';
import { logger } from './logging.js';

/**
 * Shared Redis command client and subscriber for enforcement features (MCP
 * rate limits, quotas, policy invalidation). The live-status bus keeps its own
 * clients. Commands fail fast (no offline queue) so callers can decide whether
 * to fail open or closed.
 */
export type RedisClient = ReturnType<typeof createClient>;

let command: RedisClient | undefined;
let subscriber: RedisClient | undefined;
const channelHandlers = new Map<string, Set<(message: string) => void>>();

export function startSharedRedis(url: string | undefined): RedisClient | undefined {
  if (!url || command) return command;
  command = createClient({
    url,
    disableOfflineQueue: true,
    socket: { connectTimeout: 2000, reconnectStrategy: (retries) => Math.min(retries * 200, 5000) },
  });
  subscriber = command.duplicate();
  command.on('error', (error: unknown) =>
    logger.warn('Shared Redis command client error', {
      error: { message: error instanceof Error ? error.message : 'unknown' },
    }),
  );
  subscriber.on('error', () => undefined);
  void command.connect().catch(() => undefined);
  void subscriber.connect().catch(() => undefined);
  return command;
}

export function getSharedRedis(): RedisClient | undefined {
  return command?.isReady ? command : undefined;
}

export function isSharedRedisConfigured(): boolean {
  return command !== undefined;
}

/** Subscribes to a channel; returns an unsubscribe function. Delivery is best effort. */
export async function subscribeShared(
  channel: string,
  handler: (message: string) => void,
): Promise<() => void> {
  let handlers = channelHandlers.get(channel);
  if (!handlers) {
    handlers = new Set();
    channelHandlers.set(channel, handlers);
    const registered = handlers;
    const attach = async () => {
      if (!subscriber) return;
      await subscriber.subscribe(channel, (raw) => {
        for (const fn of registered) {
          try {
            fn(raw.toString());
          } catch {
            /* A failing handler must not break other subscribers. */
          }
        }
      });
    };
    if (subscriber?.isReady) await attach().catch(() => undefined);
    else subscriber?.once('ready', () => void attach().catch(() => undefined));
  }
  handlers.add(handler);
  return () => {
    handlers?.delete(handler);
  };
}

export async function publishShared(channel: string, message: string): Promise<void> {
  const client = getSharedRedis();
  if (!client) return;
  await withRedisDeadline(client.publish(channel, message)).catch(() => undefined);
}

/** Bounds a Redis call so a stalled connection cannot hold a request. */
export function withRedisDeadline<T>(operation: Promise<T>, ms = 250): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Redis deadline exceeded')), ms);
  });
  return Promise.race([operation, timeout]).finally(() => clearTimeout(timer));
}

export async function stopSharedRedis(): Promise<void> {
  for (const client of [subscriber, command]) if (client?.isOpen) client.destroy();
  command = undefined;
  subscriber = undefined;
  channelHandlers.clear();
}

/** Test seam: inject a client double. */
export function setSharedRedisForTests(client: RedisClient | undefined): void {
  command = client;
}
