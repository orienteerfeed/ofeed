import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { OrganizerEventSummary } from '@/pages/Organizer/organizer.gql';
import { OrganizerEventsTable } from '@/pages/Organizer/OrganizerParts';

vi.mock('react-i18next', async () => {
  const { translate } = await import('./i18n-mock');
  return { useTranslation: () => ({ t: translate }) };
});
vi.mock('@tanstack/react-router', () => ({
  Link: ({
    to,
    params,
    children,
  }: {
    to: string;
    params: { eventId: string };
    children: React.ReactNode;
  }) => <a href={to.replace('$eventId', params.eventId)}>{children}</a>,
}));

const event = (
  overrides: Partial<OrganizerEventSummary>
): OrganizerEventSummary => ({
  id: 'e1',
  name: 'Spring race',
  date: '2026-05-01T08:00:00.000Z',
  timezone: 'Europe/Prague',
  location: 'Brno',
  published: true,
  managementMode: 'FULL',
  organizationId: null,
  organizationName: null,
  myRoles: [],
  myOrganizationRoles: [],
  ...overrides,
});

describe('OrganizerEventsTable', () => {
  it('shows the user roles and the organization context of each event', () => {
    render(
      <OrganizerEventsTable
        events={[
          event({ id: 'e1', myRoles: ['OWNER'] }),
          event({
            id: 'e2',
            name: 'Club cup',
            organizationId: 'org-1',
            organizationName: 'SK Brno',
            myOrganizationRoles: ['EVENT_MANAGER'],
          }),
        ]}
      />
    );
    const rows = screen.getAllByRole('row');
    expect(
      within(rows[1]!).getByText('Organizer.Roles.Event.OWNER')
    ).toBeTruthy();
    expect(
      within(rows[1]!).getByText('—', { selector: 'td.hidden' })
    ).toBeTruthy();
    expect(within(rows[2]!).getByText('SK Brno')).toBeTruthy();
    expect(
      within(rows[2]!).getByText('Organizer.Roles.Organization.EVENT_MANAGER')
    ).toBeTruthy();
  });

  it('opens the management overview instead of the owner-only settings', () => {
    render(<OrganizerEventsTable events={[event({ myRoles: ['TIMING'] })]} />);
    expect(screen.getByRole('link', { name: 'Spring race' })).toHaveAttribute(
      'href',
      '/events/e1/manage'
    );
  });
});
