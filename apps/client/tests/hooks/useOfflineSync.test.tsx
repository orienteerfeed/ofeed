import 'fake-indexeddb/auto';

import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock('@/stores/auth/session-manager', () => ({
  authenticatedFetch: fetchMock,
}));

vi.mock('@/stores/auth/auth-store', () => ({
  useUser: () => ({ id: 7 }),
}));

import { useOfflineSync } from '@/hooks/useOfflineSync';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify({ results: { data } }), { status });

describe('useOfflineSync', () => {
  it('records commands durably and reports synchronized after the server applied them', async () => {
    const applied: Array<{ commandId: string; serverSequence: number }> = [];
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes('/commands')) {
        const body = JSON.parse(String(init?.body)) as {
          commands: Array<{ commandId: string }>;
        };
        const outcomes = body.commands.map(command => {
          const serverSequence = applied.length + 1;
          applied.push({ commandId: command.commandId, serverSequence });
          return {
            status: 'APPLIED',
            commandId: command.commandId,
            aggregateVersion: 1,
            serverSequence,
          };
        });
        return json({ outcomes, serverSequence: applied.length });
      }
      const after = Number(new URL(url, 'http://x').searchParams.get('after'));
      const changes = applied
        .filter(item => item.serverSequence > after)
        .map(item => ({
          serverSequence: item.serverSequence,
          commandId: item.commandId,
          commandType: 'card.assign',
          aggregateType: 'cardAssignment',
          aggregateId: 'si:1',
          deviceId: 'd',
          payload: {},
          receivedAt: new Date(0).toISOString(),
        }));
      return json({
        changes,
        nextCursor: changes.at(-1)?.serverSequence ?? after,
        hasMore: false,
      });
    });

    const { result } = renderHook(() => useOfflineSync('event-hook'));
    await waitFor(() => expect(result.current.ready).toBe(true));

    let commandId = '';
    await act(async () => {
      const envelope = await result.current.enqueue({
        organizationId: null,
        actorId: 7,
        commandType: 'card.assign',
        aggregateId: 'si:1',
        payload: { competitorId: 1, transponderId: 'si:1' },
      });
      commandId = envelope.commandId;
    });

    await waitFor(() =>
      expect(result.current.indicator.state).toBe('ONLINE_SYNCED')
    );
    expect(applied.map(item => item.commandId)).toEqual([commandId]);
    expect(result.current.status?.serverSequence).toBe(1);
  });
});
