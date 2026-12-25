import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';

import {
  ReadoutStationController,
  type StationSnapshot,
} from '@/lib/sportident/station-controller';
import { getBluetooth } from '@/lib/sportident/web-bluetooth';
import { getSerial } from '@/lib/sportident/web-serial';
import { useUser } from '@/stores/auth/auth-store';

import type { OfflineSync } from './useOfflineSync';

export interface ReadoutStationContext {
  timeZone: string;
  /** Event zero time (epoch ms); SI 12-hour card times are resolved around it. */
  referenceEpochMs: number;
  sync: Pick<OfflineSync, 'enqueue' | 'journal'>;
}

export interface ReadoutStation {
  snapshot: StationSnapshot;
  controller: ReadoutStationController;
  serialSupported: boolean;
  bluetoothSupported: boolean;
}

/**
 * One readout station per page. Completed readouts are written to the offline
 * journal (`timing.readout.record`) and synchronized by `useOfflineSync`.
 */
export function useReadoutStation(
  context: ReadoutStationContext
): ReadoutStation {
  const user = useUser();
  const latest = useRef(context);
  latest.current = context;
  const userId = user?.id ?? null;

  const controller = useMemo(
    () =>
      new ReadoutStationController({
        timeZone: context.timeZone,
        referenceEpochMs: context.referenceEpochMs,
        deviceId: 'pending',
        record: async () => {
          throw new Error('Readout station is not ready');
        },
      }),
    // A controller lives as long as the page; context changes go through configure().
    []
  );

  useEffect(() => {
    controller.configure({
      timeZone: context.timeZone,
      referenceEpochMs: context.referenceEpochMs,
      deviceId: context.sync.journal?.deviceId ?? 'pending',
      record: async payload => {
        if (userId === null) throw new Error('Sign in to record readouts');
        const envelope = await latest.current.sync.enqueue({
          organizationId: null,
          actorId: userId,
          commandType: 'timing.readout.record',
          aggregateId: payload.transponderId,
          payload,
        });
        return envelope.commandId;
      },
    });
  }, [
    controller,
    context.timeZone,
    context.referenceEpochMs,
    context.sync.journal,
    userId,
  ]);

  useEffect(
    () => () => {
      void controller.disconnect();
    },
    [controller]
  );

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  );

  return {
    snapshot,
    controller,
    serialSupported: getSerial() !== null,
    bluetoothSupported: getBluetooth() !== null,
  };
}
