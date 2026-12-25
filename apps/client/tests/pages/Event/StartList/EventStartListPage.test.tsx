import { CombinedGraphQLErrors } from '@apollo/client';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { translate } from '../../../utils/translate';

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  revisions: [] as { revision: number; status: string }[],
  blockedBy: null as string | null,
  mutate: vi.fn(),
  refetch: vi.fn(),
}));

const operationName = vi.hoisted(
  () => (document: { definitions: { name?: { value: string } }[] }) =>
    document.definitions.find(item => item.name)?.name?.value
);

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: translate,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));
vi.mock('@apollo/client/react', () => ({
  useQuery: (
    query: Parameters<typeof operationName>[0],
    options: { skip?: boolean; variables: { revision?: number } }
  ) => {
    const base = { error: undefined, refetch: state.refetch };
    if (options.skip) return { ...base, data: undefined };
    const summary = (item: { revision: number; status: string }) => ({
      id: `r${item.revision}`,
      seed: 'seed',
      rulesetId: 'recreational',
      rulesetVersion: '1',
      competitionLevel: null,
      compliant: true,
      assignmentCount: 1,
      vacancyCount: 0,
      blockingCount: 0,
      warningCount: 0,
      createdAt: '2026-06-01T06:00:00.000Z',
      publishedAt: null,
      lockedAt: null,
      ...item,
    });
    switch (operationName(query)) {
      case 'StartListRevisions':
        return {
          ...base,
          data: { startListRevisions: state.revisions.map(summary) },
        };
      case 'StartListRevision': {
        const item = state.revisions.find(
          entry => entry.revision === options.variables.revision
        )!;
        return {
          ...base,
          data: {
            startListRevision: {
              id: `r${item.revision}`,
              summary: summary(item),
              contentHash: 'hash',
              inputChanged: false,
              zeroTime: '2026-06-01T08:00:00.000Z',
              startDefinitions: [],
              skippedClassIds: [],
              corridors: [
                { id: '1', name: '1', startLocationId: null, maxPerStart: 1 },
              ],
              classes: [
                {
                  classId: 1,
                  className: 'D21',
                  corridorId: '1',
                  intervalSeconds: 120,
                  drawMethod: 'RANDOM',
                  firstStart: null,
                  vacantSlotsBefore: 0,
                  vacantSlotsAfter: 0,
                  firstControl: '31',
                },
              ],
              firstBibNumber: null,
              starts: [
                {
                  competitorId: 1,
                  classId: 1,
                  corridorId: '1',
                  startTime: '2026-06-01T08:00:00.000Z',
                  bibNumber: null,
                  pinned: false,
                  firstname: 'Ada',
                  lastname: 'Alpha',
                  organisation: null,
                  organisationId: 5,
                },
                {
                  competitorId: 2,
                  classId: 1,
                  corridorId: '1',
                  startTime: '2026-06-01T08:02:00.000Z',
                  bibNumber: null,
                  pinned: false,
                  firstname: 'Bob',
                  lastname: 'Beta',
                  organisation: 'Club 5',
                  organisationId: 5,
                },
                {
                  competitorId: 3,
                  classId: 1,
                  corridorId: '1',
                  startTime: '2026-06-01T08:08:00.000Z',
                  bibNumber: null,
                  pinned: false,
                  firstname: 'Cy',
                  lastname: 'Gamma',
                  organisation: null,
                  organisationId: null,
                },
              ],
              vacancies: [
                {
                  classId: 1,
                  corridorId: '1',
                  startTime: '2026-06-01T08:10:00.000Z',
                },
              ],
              unassigned: [],
              violations: [],
            },
          },
        };
      }
      case 'StartListSetup':
        return {
          ...base,
          data: {
            startListSetup: {
              zeroTime: '2026-06-01T08:00:00.000Z',
              canPublish: state.blockedBy === null,
              blockedBy: state.blockedBy,
              rulesetId: null,
              competitionLevel: null,
              rulesets: [],
              classes: [],
            },
          },
        };
      default:
        return { ...base, data: undefined };
    }
  },
  useMutation: (mutation: Parameters<typeof operationName>[0]) => [
    (options: unknown) => state.mutate(operationName(mutation), options),
  ],
}));
vi.mock('@/hooks/useEvent', () => ({
  useEvent: () => ({ event: { name: 'Test', timezone: 'Europe/Prague' } }),
}));
vi.mock('@/hooks/useEventAccess', () => ({
  useEventAccess: () => ({
    can: (permission: string) => state.permissions.includes(permission),
  }),
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock('@/templates/EventManageLayout', () => ({
  EventManageLayout: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));

import { EventStartListPage } from '@/pages/Event/StartList/EventStartListPage';

const show = (revision?: number) =>
  render(
    <EventStartListPage
      eventId="race"
      revision={revision}
      onRevisionChange={vi.fn()}
    />
  );

describe('EventStartListPage', () => {
  beforeEach(() => {
    state.permissions = ['startlist.read', 'startlist.publish'];
    state.revisions = [
      { revision: 2, status: 'VALIDATED' },
      { revision: 1, status: 'LOCKED' },
    ];
    state.blockedBy = null;
    state.mutate.mockReset().mockResolvedValue({ data: {} });
    state.refetch.mockReset().mockResolvedValue({});
  });

  it('does not offer to replace a locked list without the lock permission', () => {
    show();
    expect(
      screen.queryByRole('button', { name: 'Publish' })
    ).not.toBeInTheDocument();
  });

  it('names the locked list and sends the replacement explicitly', async () => {
    state.permissions.push('startlist.lock');
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('This replaces a locked start list.');
    expect(state.mutate).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish' }));
    await waitFor(() =>
      expect(state.mutate).toHaveBeenCalledWith('PublishStartListRevision', {
        variables: {
          eventId: 'race',
          revision: 2,
          contentHash: 'hash',
          replaceLocked: true,
        },
      })
    );
  });

  it('explains a concurrent change and reads the current state', async () => {
    state.permissions = ['startlist.read', 'startlist.modify'];
    state.mutate.mockRejectedValue(
      new CombinedGraphQLErrors({
        errors: [
          { message: 'raw', extensions: { code: 'START_LIST_CHANGED' } },
        ],
      })
    );
    show();
    fireEvent.click(screen.getAllByRole('button', { name: /^Edit start/ })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Somebody changed the revision/
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(state.refetch).toHaveBeenCalled();
  });

  it.each([
    ['EXTERNAL_SOURCE', /made by another application/],
    ['EXTERNAL_START_LIST', /made by another application/],
    ['NO_DATA_SOURCE', /Set it in the event settings/],
  ])('refuses to draw and publish because of %s', (blockedBy, message) => {
    state.blockedBy = blockedBy;
    state.permissions.push('startlist.generate', 'startlist.lock');
    show();
    expect(screen.getByText(message).closest('[role="status"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'New draw' })).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: 'Publish' })
    ).not.toBeInTheDocument();
  });

  it('shows the start list by interval and by class with its warnings', () => {
    show();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'By class' }), {
      button: 0,
    });
    fireEvent.click(screen.getByRole('tab', { name: 'By class' }));
    expect(screen.getByRole('tab', { name: 'By class' })).toHaveAttribute(
      'data-state',
      'active'
    );
    // Gap of two intervals, and clubmates one after another.
    expect(
      screen.getByText('Gap in the grid: 2 intervals missing')
    ).toBeVisible();
    expect(
      screen.getByText('Same club as the previous competitor')
    ).toBeVisible();
    expect(screen.getByText('Gaps in the grid: 1')).toBeVisible();
  });

  it('prints the overview of the selected view', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    show();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'By interval' }), {
      button: 0,
    });
    fireEvent.click(screen.getByRole('tab', { name: 'By interval' }));
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect(
      screen.getByRole('article', { name: 'Start list by interval' })
    ).toBeInTheDocument();
    window.dispatchEvent(new Event('afterprint'));
    await waitFor(() =>
      expect(screen.queryByRole('article')).not.toBeInTheDocument()
    );
    print.mockRestore();
  });

  describe('drag and drop of a start', () => {
    const rowOf = (name: string) => screen.getByText(name).closest('tr')!;
    const dragOnto = (from: HTMLElement, to: HTMLElement) => {
      const dataTransfer = {
        setData: vi.fn(),
        effectAllowed: '',
        dropEffect: '',
      };
      fireEvent.dragStart(from, { dataTransfer });
      fireEvent.dragOver(to, { dataTransfer });
      fireEvent.drop(to, { dataTransfer });
      fireEvent.dragEnd(from, { dataTransfer });
    };
    const swapped = {
      variables: {
        eventId: 'race',
        revision: 2,
        contentHash: 'hash',
        changes: [
          { competitorId: 1, startTime: '2026-06-01T08:08:00.000Z' },
          { competitorId: 3, startTime: '2026-06-01T08:00:00.000Z' },
        ],
      },
    };

    beforeEach(() => {
      state.permissions = ['startlist.read', 'startlist.modify'];
    });

    it('swaps the start times of two competitors of a class in the table', async () => {
      show();
      expect(rowOf('Alpha Ada')).toHaveAttribute('draggable', 'true');
      dragOnto(rowOf('Alpha Ada'), rowOf('Gamma Cy'));
      await waitFor(() =>
        expect(state.mutate).toHaveBeenCalledWith(
          'UpdateStartListRevision',
          swapped
        )
      );
      expect(state.mutate).toHaveBeenCalledTimes(1);
    });

    it('swaps them in the view by class as well', async () => {
      show();
      fireEvent.mouseDown(screen.getByRole('tab', { name: 'By class' }), {
        button: 0,
      });
      fireEvent.click(screen.getByRole('tab', { name: 'By class' }));
      dragOnto(rowOf('Alpha Ada'), rowOf('Gamma Cy'));
      await waitFor(() =>
        expect(state.mutate).toHaveBeenCalledWith(
          'UpdateStartListRevision',
          swapped
        )
      );
    });

    const moved = {
      variables: {
        eventId: 'race',
        revision: 2,
        contentHash: 'hash',
        // Only this one change: the server turns the old time into a slot.
        changes: [{ competitorId: 1, startTime: '2026-06-01T08:10:00.000Z' }],
      },
    };

    it('moves a start to a vacant slot of its class in the table', async () => {
      show();
      dragOnto(rowOf('Alpha Ada'), rowOf('vacant slot'));
      await waitFor(() =>
        expect(state.mutate).toHaveBeenCalledWith(
          'UpdateStartListRevision',
          moved
        )
      );
      expect(state.mutate).toHaveBeenCalledTimes(1);
    });

    it('moves it to a vacant slot in the view by class as well', async () => {
      show();
      fireEvent.mouseDown(screen.getByRole('tab', { name: 'By class' }), {
        button: 0,
      });
      fireEvent.click(screen.getByRole('tab', { name: 'By class' }));
      dragOnto(rowOf('Alpha Ada'), rowOf('vacant slot'));
      await waitFor(() =>
        expect(state.mutate).toHaveBeenCalledWith(
          'UpdateStartListRevision',
          moved
        )
      );
    });

    it('does not drag a vacant slot', () => {
      show();
      expect(rowOf('vacant slot')).not.toHaveAttribute('draggable');
    });

    it('marks the row it would drop on and ignores a drop on itself', () => {
      show();
      const from = rowOf('Alpha Ada');
      const dataTransfer = {
        setData: vi.fn(),
        effectAllowed: '',
        dropEffect: '',
      };
      fireEvent.dragStart(from, { dataTransfer });
      fireEvent.dragOver(rowOf('Beta Bob'), { dataTransfer });
      expect(rowOf('Beta Bob')).toHaveAttribute('data-drag', 'target');
      expect(from).toHaveAttribute('data-drag', 'dragging');
      fireEvent.dragOver(from, { dataTransfer });
      fireEvent.drop(from, { dataTransfer });
      expect(state.mutate).not.toHaveBeenCalled();
    });

    it('is not offered without the permission to modify', () => {
      state.permissions = ['startlist.read'];
      show();
      expect(rowOf('Alpha Ada')).not.toHaveAttribute('draggable');
    });

    it('is not offered for a locked revision', () => {
      show(1);
      expect(rowOf('Alpha Ada')).not.toHaveAttribute('draggable');
    });
  });

  it('offers no changes of a locked revision', () => {
    state.permissions = [
      'startlist.read',
      'startlist.modify',
      'startlist.publish',
      'startlist.lock',
    ];
    show(1);
    for (const name of [/^Edit start/, 'Check again', 'Publish', 'Lock']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });
});
