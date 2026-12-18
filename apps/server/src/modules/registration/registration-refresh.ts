import { registrationSportSchema } from '@repo/shared';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import { ensureRegistrationsSynchronized } from './registration.service.js';

const CHECK_INTERVAL_MS = 5 * 60_000;

export function startRegistrationRefresh(
  prisma: AppPrismaClient,
  report: (error: unknown) => void,
) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void>;

  const refresh = async () => {
    try {
      const linked = await prisma.userIdentity.findFirst({
        where: { provider: 'ORIS', user: { deletedAt: null } },
        select: { id: true },
      });
      if (!linked || stopped) return;

      const now = new Date();
      const results = await Promise.allSettled(
        registrationSportSchema.options.map((sport) =>
          ensureRegistrationsSynchronized({ sport, year: now.getUTCFullYear(), now }),
        ),
      );
      for (const result of results) {
        if (result.status === 'rejected') report(result.reason);
      }
    } catch (error) {
      report(error);
    } finally {
      if (!stopped) {
        timer = setTimeout(() => {
          running = refresh();
        }, CHECK_INTERVAL_MS);
        timer.unref();
      }
    }
  };

  running = refresh();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await running;
  };
}
