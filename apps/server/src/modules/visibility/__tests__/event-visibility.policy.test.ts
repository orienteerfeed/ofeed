import { beforeEach, describe, expect, it, vi } from 'vitest';

const permissions = vi.hoisted(() => ({ current: new Set<string>() }));
vi.mock('../../organizer/access.service.js', () => ({
  loadEventAccess: vi.fn(async () => {
    if (permissions.current.size === 0) {
      const error = Object.assign(new Error('Forbidden'), { statusCode: 404, name: 'AuthzError' });
      throw error;
    }
    return { permissions: permissions.current };
  }),
}));
vi.mock('../../../utils/authz.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/authz.js')>();
  return {
    ...actual,
    isAuthzError: (error: unknown) => (error as { name?: string })?.name === 'AuthzError',
  };
});

import {
  EventNotVisibleError,
  resolveClassVisibility,
  resolveEventVisibility,
} from '../event-visibility.policy.js';

const auth = { isAuthenticated: true, type: 'jwt', userId: 5 } as const;
const NOW = new Date('2026-12-19T12:00:00Z');

function dbFor(event: Record<string, unknown> | null, lastStart: Date | null = null) {
  return {
    event: { findUnique: vi.fn(async () => event) },
    competitor: {
      groupBy: vi.fn(async () =>
        lastStart ? [{ classId: 1, _max: { startTime: lastStart } }] : [],
      ),
    },
  } as never;
}

const baseEvent = {
  id: 'evt1',
  published: true,
  splitPublicationMode: 'UNRESTRICTED',
  splitPublicationAt: null,
  startListRevisions: [],
  _count: { startListRevisions: 0 },
};

beforeEach(() => {
  permissions.current = new Set();
});

describe('resolveEventVisibility', () => {
  it('hides unpublished events from the public and makes missing and hidden look the same', async () => {
    await expect(
      resolveEventVisibility(dbFor({ ...baseEvent, published: false }), auth, 'evt1', {
        allowStaffAccess: true,
      }),
    ).rejects.toBeInstanceOf(EventNotVisibleError);
    await expect(
      resolveEventVisibility(dbFor(null), auth, 'evt1', { allowStaffAccess: true }),
    ).rejects.toBeInstanceOf(EventNotVisibleError);
  });

  it('shows unpublished events to staff only when the connector may use staff access', async () => {
    permissions.current = new Set(['event.read', 'results.read', 'startlist.read']);
    const draft = { ...baseEvent, published: false };
    const staff = await resolveEventVisibility(dbFor(draft), auth, 'evt1', {
      allowStaffAccess: true,
    });
    expect(staff).toMatchObject({ isStaff: true, canReadResults: true, canReadStartList: true });
    await expect(
      resolveEventVisibility(dbFor(draft), auth, 'evt1', { allowStaffAccess: false }),
    ).rejects.toBeInstanceOf(EventNotVisibleError);
  });

  it('keeps an OFeed start list private until a revision is published', async () => {
    const drawn = { ...baseEvent, startListRevisions: [], _count: { startListRevisions: 2 } };
    expect(
      (await resolveEventVisibility(dbFor(drawn), auth, 'evt1', { allowStaffAccess: false }))
        .canReadStartList,
    ).toBe(false);
    const published = { ...drawn, startListRevisions: [{ id: 'r1' }] };
    expect(
      (await resolveEventVisibility(dbFor(published), auth, 'evt1', { allowStaffAccess: false }))
        .canReadStartList,
    ).toBe(true);
  });

  it('never exposes course geometry or entries without the staff permission', async () => {
    const visibility = await resolveEventVisibility(dbFor(baseEvent), auth, 'evt1', {
      allowStaffAccess: false,
    });
    expect(visibility.canReadCourseGeometry).toBe(false);
    expect(visibility.canReadEntries).toBe(false);
  });
});

describe('resolveClassVisibility', () => {
  const resolve = async (
    event: Record<string, unknown>,
    resultListMode: string | null,
    options: { staff?: boolean; lastStart?: Date | null } = {},
  ) => {
    if (options.staff) permissions.current = new Set(['event.read', 'results.read']);
    const db = dbFor(event, options.lastStart ?? null);
    const visibility = await resolveEventVisibility(db, auth, 'evt1', {
      allowStaffAccess: Boolean(options.staff),
    });
    const map = await resolveClassVisibility(
      db,
      visibility,
      [{ id: 1, resultListMode: resultListMode as never }],
      NOW,
    );
    return map.get(1)!;
  };

  it('Default: ranks, times, splits and analytics', async () => {
    expect(await resolve(baseEvent, null)).toMatchObject({
      resultMode: 'Default',
      showRanks: true,
      showTimes: true,
      splitsVisible: true,
      analyticsAllowed: true,
    });
  });

  it('Unordered: times but no ranks and no ranking analytics', async () => {
    expect(await resolve(baseEvent, 'Unordered')).toMatchObject({
      showRanks: false,
      showTimes: true,
      analyticsAllowed: false,
    });
  });

  it('UnorderedNoTimes: no ranks, no times, no splits (they would reveal the time)', async () => {
    expect(await resolve(baseEvent, 'UnorderedNoTimes')).toMatchObject({
      showRanks: false,
      showTimes: false,
      splitsVisible: false,
      splitsReason: 'HIDDEN_BY_RESULT_MODE',
      analyticsAllowed: false,
    });
  });

  it('withholds splits until the last start or the scheduled time', async () => {
    const lastStart = { ...baseEvent, splitPublicationMode: 'LAST_START' };
    expect(
      await resolve(lastStart, null, { lastStart: new Date('2026-12-19T13:00:00Z') }),
    ).toMatchObject({
      splitsVisible: false,
      splitsReason: 'WAITING_FOR_LAST_START',
      analyticsAllowed: false,
    });
    expect(
      await resolve(lastStart, null, { lastStart: new Date('2026-12-19T11:00:00Z') }),
    ).toMatchObject({ splitsVisible: true });
    const scheduled = {
      ...baseEvent,
      splitPublicationMode: 'SCHEDULED',
      splitPublicationAt: new Date('2026-12-20T00:00:00Z'),
    };
    expect(await resolve(scheduled, null)).toMatchObject({
      splitsVisible: false,
      splitsReason: 'WAITING_FOR_SCHEDULED',
    });
    expect(await resolve({ ...baseEvent, splitPublicationMode: 'DISABLED' }, null)).toMatchObject({
      splitsVisible: false,
      splitsReason: 'DISABLED',
    });
  });

  it('lets staff with results.read see hidden data only through staff access', async () => {
    const hidden = { ...baseEvent, splitPublicationMode: 'DISABLED' };
    expect(await resolve(hidden, 'UnorderedNoTimes', { staff: true })).toMatchObject({
      showRanks: true,
      showTimes: true,
      splitsVisible: true,
      splitsReason: 'STAFF',
    });
  });
});
