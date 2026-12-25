import { useEffect, useRef, useState } from 'react';

import type { LocalReadout } from '@/lib/sportident/station-controller';

import {
  useLoadReadoutReceipt,
  type ReadoutReceipt,
} from './useReadoutReceipt';

const FAST_POLL_MS = 400;
const SLOW_POLL_MS = 2_000;
const FAST_FOR_MS = 10_000;
/** Later the competitor has left the finish; the receipt stays in the table. */
export const PRINT_WAIT_MS = 120_000;

interface Waiting {
  commandId: string;
  cardNumber: number;
  sinceMs: number;
}

export interface ReceiptPrintQueueOptions {
  eventId: string;
  enabled: boolean;
  readouts: readonly LocalReadout[];
  /** Command ids of readouts removed on this page. */
  voided: ReadonlySet<string>;
  print: (receipt: ReadoutReceipt) => Promise<boolean>;
}

/**
 * Prints the receipt of every card read on this device, once and in the order
 * of reading, as soon as OFeed evaluated it. Cards read quickly one after
 * another each get their receipt. Readouts made while the option was off are
 * never printed. Returns the cards whose receipt was not printed.
 */
export function useReceiptPrintQueue({
  eventId,
  enabled,
  readouts,
  voided,
  print,
}: ReceiptPrintQueueOptions): { missed: number[]; dismiss: () => void } {
  const load = useLoadReadoutReceipt(eventId);
  const seen = useRef(new Set<string>());
  const waiting = useRef<Waiting[]>([]);
  const latest = useRef({ load, print, voided });
  latest.current = { load, print, voided };
  const mounted = useRef(false);
  const running = useRef(false);
  /** Ends the pause between two rounds when another card arrives. */
  const wake = useRef<() => void>(() => undefined);
  const [missed, setMissed] = useState<number[]>([]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      wake.current();
    };
  }, []);

  useEffect(() => {
    const miss = (item: Waiting) =>
      setMissed(cards => [...cards, item.cardNumber]);

    const tryItem = async (item: Waiting) => {
      const done = () => {
        waiting.current = waiting.current.filter(other => other !== item);
      };
      if (latest.current.voided.has(item.commandId)) {
        done();
        return;
      }
      let receipt: ReadoutReceipt | null = null;
      try {
        receipt = await latest.current.load(item.commandId);
      } catch {
        // Not synchronized yet or OFeed unreachable: tried again next round.
      }
      // Switched off or left the page meanwhile.
      if (!mounted.current || !waiting.current.includes(item)) return;
      if (receipt) {
        // Removed first: a receipt must never be printed twice.
        done();
        if (!(await latest.current.print(receipt))) miss(item);
      } else if (Date.now() - item.sinceMs >= PRINT_WAIT_MS) {
        done();
        miss(item);
      }
    };

    const run = async () => {
      if (running.current) {
        wake.current();
        return;
      }
      running.current = true;
      while (mounted.current) {
        for (const item of [...waiting.current]) await tryItem(item);
        const newest = waiting.current.at(-1);
        if (!newest) break;
        const fast = Date.now() - newest.sinceMs < FAST_FOR_MS;
        await new Promise<void>(resolve => {
          const timer = setTimeout(resolve, fast ? FAST_POLL_MS : SLOW_POLL_MS);
          wake.current = () => {
            clearTimeout(timer);
            resolve();
          };
        });
      }
      running.current = false;
    };

    if (!enabled) waiting.current = [];
    // The list is newest first.
    for (const readout of [...readouts].reverse()) {
      const { commandId } = readout;
      if (readout.status !== 'RECORDED' || commandId === null) continue;
      if (seen.current.has(commandId)) continue;
      seen.current.add(commandId);
      if (enabled) {
        waiting.current.push({
          commandId,
          cardNumber: readout.cardNumber,
          sinceMs: Date.now(),
        });
      }
    }
    if (waiting.current.length > 0) void run();
  }, [enabled, readouts]);

  return { missed, dismiss: () => setMissed([]) };
}
