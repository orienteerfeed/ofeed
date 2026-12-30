import { MockedProvider } from '@apollo/client/testing/react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MY_ORGANIZER_ORGANIZATIONS } from '@/pages/Organizer/organizer.gql';
import { OrganizerWorkspaceHeader } from '@/pages/Organizer/OrganizerWorkspaceHeader';

const navigate = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', async () => {
  const { translate } = await import('./i18n-mock');
  return { useTranslation: () => ({ t: translate }) };
});
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));

const organizationsMock = {
  request: { query: MY_ORGANIZER_ORGANIZATIONS },
  result: {
    data: {
      myOrganizerOrganizations: [
        {
          id: 'org-1',
          slug: 'sk-brno',
          kind: 'ORIENTEERING_CLUB',
          displayName: 'SK Brno',
          clubVerifiedAt: null,
          myRoles: ['MEMBER', 'OWNER'],
        },
        {
          id: 'org-2',
          slug: 'timing-co',
          kind: 'TIMING_COMPANY',
          displayName: 'Timing Co',
          clubVerifiedAt: null,
          myRoles: ['FINANCE_MANAGER'],
        },
      ],
    },
  },
};

function openSwitcher() {
  const trigger = screen.getByRole('combobox', {
    name: 'Pages.Organizer.Workspace.Label',
  });
  fireEvent.pointerDown(trigger, {
    button: 0,
    ctrlKey: false,
    pointerType: 'mouse',
  });
}

beforeEach(() => {
  navigate.mockClear();
});

describe('OrganizerWorkspaceHeader', () => {
  it('lists the personal workspace and organizations with my roles', async () => {
    render(
      <MockedProvider mocks={[organizationsMock]}>
        <OrganizerWorkspaceHeader workspace="personal" title="Workspace" />
      </MockedProvider>
    );
    await waitFor(() =>
      expect(
        screen.getByRole('combobox', {
          name: 'Pages.Organizer.Workspace.Label',
        })
      ).toBeEnabled()
    );
    openSwitcher();

    const options = await screen.findAllByRole('option');
    expect(options.map(option => option.textContent)).toEqual([
      'Pages.Organizer.Workspace.Personal',
      // Roles are ordered by the registry, not by the server response.
      'SK Brno(Organizer.Roles.Organization.OWNER, Organizer.Roles.Organization.MEMBER)',
      'Timing Co(Organizer.Roles.Organization.FINANCE_MANAGER)',
    ]);
  });

  it('switches to an organization workspace', async () => {
    render(
      <MockedProvider mocks={[organizationsMock]}>
        <OrganizerWorkspaceHeader workspace="personal" title="Workspace" />
      </MockedProvider>
    );
    await waitFor(() =>
      expect(
        screen.getByRole('combobox', {
          name: 'Pages.Organizer.Workspace.Label',
        })
      ).toBeEnabled()
    );
    openSwitcher();
    fireEvent.click(await screen.findByRole('option', { name: /Timing Co/ }));

    expect(navigate).toHaveBeenCalledWith({
      to: '/organizer/organizations/$organizationId',
      params: { organizationId: 'org-2' },
    });
  });

  it('switches back to the personal workspace', async () => {
    render(
      <MockedProvider mocks={[organizationsMock]}>
        <OrganizerWorkspaceHeader workspace="org-1" title="SK Brno" />
      </MockedProvider>
    );
    await waitFor(() =>
      expect(
        screen.getByRole('combobox', {
          name: 'Pages.Organizer.Workspace.Label',
        })
      ).toBeEnabled()
    );
    openSwitcher();
    fireEvent.click(
      await screen.findByRole('option', {
        name: 'Pages.Organizer.Workspace.Personal',
      })
    );

    expect(navigate).toHaveBeenCalledWith({ to: '/organizer' });
  });
});
