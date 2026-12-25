import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const load = vi.hoisted(() => vi.fn());
vi.mock('@/pages/Event/Readout/useReadoutReceipt', () => ({
  useLoadReadoutReceipt: () => load,
}));

import type { LocalReadout } from '@/lib/sportident/station-controller';
import {
  PRINT_WAIT_MS,
  useReceiptPrintQueue,
} from '@/pages/Event/Readout/useReceiptPrintQueue';

const readout = (
  n: number,
  status: LocalReadout['status'] = 'RECORDED'
): LocalReadout => ({
  id: `id-${n}`,
  cardNumber: n,
  cardType: 'SI8',
  punchCount: 1,
  readAtMs: 0,
  status,
  duplicate: false,
  commandId: status === 'RECORDED' ? `cmd-${n}` : null,
  message: null,
  startMs: null,
  finishMs: null,
});

const print = vi.fn();
/** Readouts OFeed has already evaluated. */
let known: Set<string>;

function queue(initial: { enabled?: boolean; readouts?: LocalReadout[] } = {}) {
  return renderHook(
    (props: {
      enabled: boolean;
      readouts: LocalReadout[];
      voided: ReadonlySet<string>;
    }) => useReceiptPrintQueue({ eventId: 'e', print, ...props }),
    {
      initialProps: {
        enabled: true,
        readouts: [],
        voided: new Set<string>() as ReadonlySet<string>,
        ...initial,
      },
    }
  );
}
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const printed = () =>
  print.mock.calls.map(([receipt]) => (receipt as { id: string }).id);

beforeEach(() => {
  vi.useFakeTimers();
  known = new Set();
  print.mockReset().mockResolvedValue(true);
  load.mockReset().mockImplementation(async (id: string) => {
    if (!known.has(id)) throw new Error('404');
    return { id };
  });
});
afterEach(() => vi.useRealTimers());

const voided: ReadonlySet<string> = new Set();

describe('useReceiptPrintQueue', () => {
  it('prints every card once when several are read before the first result', async () => {
    const { rerender } = queue();
    rerender({ enabled: true, voided, readouts: [readout(1)] });
    rerender({ enabled: true, voided, readouts: [readout(2), readout(1)] });
    const all = [readout(3), readout(2), readout(1)];
    rerender({ enabled: true, voided, readouts: all });
    await advance(0);
    expect(print).not.toHaveBeenCalled();
    known = new Set(['cmd-1', 'cmd-2', 'cmd-3']);
    await advance(400);
    expect(printed()).toEqual(['cmd-1', 'cmd-2', 'cmd-3']);
    rerender({ enabled: true, voided, readouts: [...all] });
    await advance(60_000);
    expect(print).toHaveBeenCalledTimes(3);
  });

  it('does not let a waiting card delay the next one', async () => {
    const { rerender } = queue({ readouts: [readout(1)] });
    await advance(30_000);
    known.add('cmd-2');
    rerender({ enabled: true, voided, readouts: [readout(2), readout(1)] });
    await advance(0);
    expect(printed()).toEqual(['cmd-2']);
    known.add('cmd-1');
    await advance(2_000);
    expect(printed()).toEqual(['cmd-2', 'cmd-1']);
  });

  it('never prints cards read while it was off', async () => {
    known = new Set(['cmd-1', 'cmd-2']);
    const { rerender } = queue({ enabled: false, readouts: [readout(1)] });
    rerender({ enabled: true, voided, readouts: [readout(1)] });
    await advance(5_000);
    expect(print).not.toHaveBeenCalled();
    rerender({ enabled: true, voided, readouts: [readout(2), readout(1)] });
    await advance(0);
    expect(printed()).toEqual(['cmd-2']);
  });

  it('drops waiting cards when switched off or removed', async () => {
    const { rerender } = queue({ readouts: [readout(2), readout(1)] });
    await advance(0);
    const readouts = [readout(2), readout(1)];
    rerender({ enabled: true, voided: new Set(['cmd-1']), readouts });
    known = new Set(['cmd-1', 'cmd-2']);
    await advance(400);
    expect(printed()).toEqual(['cmd-2']);

    known = new Set();
    const more = [readout(3), ...readouts];
    rerender({ enabled: true, voided, readouts: more });
    rerender({ enabled: false, voided, readouts: more });
    known.add('cmd-3');
    await advance(5_000);
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('waits for a readout still being saved', async () => {
    known.add('cmd-1');
    const { rerender } = queue({ readouts: [readout(1, 'SAVING')] });
    await advance(1_000);
    expect(print).not.toHaveBeenCalled();
    rerender({ enabled: true, voided, readouts: [readout(1)] });
    await advance(0);
    expect(printed()).toEqual(['cmd-1']);
  });

  it('names the cards it could not print', async () => {
    const { result, rerender } = queue({ readouts: [readout(1)] });
    await advance(PRINT_WAIT_MS + 2_000);
    expect(result.current.missed).toEqual([1]);
    // Too late: not printed when OFeed is reachable again.
    known = new Set(['cmd-1', 'cmd-2']);
    print.mockResolvedValue(false);
    rerender({ enabled: true, voided, readouts: [readout(2), readout(1)] });
    await advance(5_000);
    expect(print).toHaveBeenCalledTimes(1);
    expect(result.current.missed).toEqual([1, 2]);
    act(() => result.current.dismiss());
    expect(result.current.missed).toEqual([]);
  });

  it('stops when the page is left', async () => {
    const { unmount } = queue({ readouts: [readout(1)] });
    await advance(0);
    unmount();
    const calls = load.mock.calls.length;
    known.add('cmd-1');
    await advance(10_000);
    expect(load).toHaveBeenCalledTimes(calls);
    expect(print).not.toHaveBeenCalled();
  });
});
