import { fireEvent, render, screen } from '@testing-library/react';
import type { DocumentNode } from 'graphql';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CrossClassDuel } from '../../../src/pages/Event/CrossClassDuel';
import type { CrossClassSelection } from '../../../src/pages/Event/cross-class-duel.utils';

const mocks = vi.hoisted(() => ({
  results: {} as Record<string, unknown>,
  variables: {} as Record<string, unknown>,
  refetch: vi.fn(),
}));

vi.mock('@apollo/client/react', () => ({
  useQuery: (
    query: DocumentNode,
    options: { skip?: boolean; variables?: unknown }
  ) => {
    const definition = query.definitions[0];
    const name =
      definition && 'name' in definition ? definition.name!.value : '';
    if (!options.skip) mocks.variables[name] = options.variables;
    return {
      ...(options.skip ? {} : (mocks.results[name] as object)),
      refetch: mocks.refetch,
    };
  },
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { resolvedLanguage: 'en' },
  }),
}));
vi.mock('@/hooks/useAuth', () => ({ useIsAuthenticated: () => true }));
vi.mock('../../../src/pages/Event/EventFavoritesProvider', () => ({
  useEventFavorites: () => ({ ids: new Set([2]), loading: false }),
}));

const candidates = {
  classes: [{ id: 1, name: 'H21', accessible: true, sharedLegs: 4 }],
  competitors: [1, 2, 3].map(id => ({
    id,
    classId: 1,
    firstname: 'Jan',
    lastname: `Runner${id}`,
    organisation: null,
  })),
};

const renderDuel = (selection: CrossClassSelection) =>
  render(
    <CrossClassDuel
      eventId="race"
      selection={selection}
      onSelectionChange={vi.fn()}
    />
  );

describe('CrossClassDuel', () => {
  beforeEach(() => {
    mocks.variables = {};
    mocks.results = {
      MyCrossClassDuelCompetitors: {
        data: { myCrossClassDuelCompetitorIds: [1] },
      },
      CrossClassDuelCandidates: {
        data: { crossClassDuelCandidates: candidates },
      },
      CrossClassDuel: {},
    };
  });

  it('locks the picker until the answer for the reference arrives', () => {
    mocks.results.CrossClassDuelCandidates = {
      previousData: { crossClassDuelCandidates: candidates },
      loading: true,
    };
    renderDuel({ referenceId: 1, ids: null });
    for (const box of screen.getAllByRole('checkbox')) {
      expect(box).toBeDisabled();
    }
  });

  it('frees the slot of a chosen competitor who is no longer offered', () => {
    renderDuel({ referenceId: 1, ids: [2, 99] });
    expect(mocks.variables.CrossClassDuel).toMatchObject({
      competitorIds: [2],
    });
    expect(
      screen.getByText('Pages.Event.Splits.CrossClass.Excluded')
    ).toBeInTheDocument();
  });

  it('reports a failed own-result lookup and offers a retry', () => {
    mocks.results.MyCrossClassDuelCompetitors = { error: new Error('down') };
    renderDuel({ referenceId: null, ids: null });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Pages.Event.Splits.CrossClass.MyResultError'
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Notifications.Retry' })
    );
    expect(mocks.refetch).toHaveBeenCalled();
  });
});
