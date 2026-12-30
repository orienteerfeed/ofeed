import { MockedProvider } from '@apollo/client/testing/react';
import type { MockLink } from '@apollo/client/testing';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ARCHIVE_ORGANIZER_ORGANIZATION,
  MY_ORGANIZER_ORGANIZATIONS,
  type OrganizerOrganization,
} from '@/pages/Organizer/organizer.gql';
import { OrganizationDangerZone } from '@/pages/Organizer/OrganizationDangerZone';

const navigate = vi.fn();

vi.mock('react-i18next', async () => {
  const { translate } = await import('./i18n-mock');
  return { useTranslation: () => ({ t: translate }) };
});
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
}));
vi.mock('@/utils/toast', () => ({ toast: vi.fn() }));

const organization = {
  id: 'org',
  slug: 'chc',
  displayName: 'K.O.B. Choceň',
} as OrganizerOrganization;

const listMock: MockLink.MockedResponse = {
  request: { query: MY_ORGANIZER_ORGANIZATIONS },
  result: { data: { myOrganizerOrganizations: [] } },
  maxUsageCount: Number.POSITIVE_INFINITY,
};

type ArchiveResult = { data: { archiveOrganizerOrganization: boolean } };

function renderZone(archive: () => ArchiveResult) {
  return render(
    <MockedProvider
      mocks={[
        listMock,
        {
          request: {
            query: ARCHIVE_ORGANIZER_ORGANIZATION,
            variables: { organizationId: 'org' },
          },
          result: archive,
        },
      ]}
    >
      <OrganizationDangerZone organization={organization} />
    </MockedProvider>
  );
}

const confirmButton = () =>
  screen.getByRole('button', {
    name: 'Pages.Organizer.Organization.ArchiveConfirm',
  });

describe('OrganizationDangerZone', () => {
  beforeEach(() => navigate.mockReset());

  it('keeps the confirm button disabled until the slug is typed', async () => {
    const archive = vi.fn<() => ArchiveResult>(() => ({
      data: { archiveOrganizerOrganization: true },
    }));
    renderZone(archive);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Organizer.Organization.Archive',
      })
    );
    expect(confirmButton()).toBeDisabled();

    const input = screen.getByLabelText(
      'Pages.Organizer.Organization.ArchiveTypeSlug(chc)'
    );
    fireEvent.change(input, { target: { value: 'other' } });
    expect(confirmButton()).toBeDisabled();
    fireEvent.change(input, { target: { value: 'chc' } });
    expect(confirmButton()).toBeEnabled();
    expect(archive).not.toHaveBeenCalled();
  });

  it('archives and returns to the organizer overview', async () => {
    const archive = vi.fn<() => ArchiveResult>(() => ({
      data: { archiveOrganizerOrganization: true },
    }));
    renderZone(archive);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Organizer.Organization.Archive',
      })
    );
    fireEvent.change(
      screen.getByLabelText(
        'Pages.Organizer.Organization.ArchiveTypeSlug(chc)'
      ),
      { target: { value: 'chc' } }
    );
    fireEvent.click(confirmButton());

    await waitFor(() => expect(archive).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({ to: '/organizer', params: {} })
    );
  });
});
