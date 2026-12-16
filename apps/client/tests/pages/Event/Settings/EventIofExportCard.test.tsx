import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventIofExportCard } from '@/pages/Event/Settings/EventIofExportCard';
import type { EventUiPermission } from '@/lib/event-access';

const mocks = vi.hoisted(() => ({ getBlob: vi.fn(), toast: vi.fn() }));

vi.mock('react-i18next', async () => {
  const { translate } = await import('../../Organizer/i18n-mock');
  return { useTranslation: () => ({ t: translate }) };
});
vi.mock('@/hooks/useApi', () => ({
  useApi: () => ({ getBlob: mocks.getBlob }),
}));
vi.mock('@/utils/toast', () => ({ toast: mocks.toast }));

const allowing =
  (...permissions: EventUiPermission[]) =>
  (permission: EventUiPermission) =>
    permissions.includes(permission);

beforeEach(() => {
  mocks.getBlob.mockReset();
  mocks.toast.mockReset();
  URL.createObjectURL = vi.fn(() => 'blob:export');
  URL.revokeObjectURL = vi.fn();
});

describe('EventIofExportCard', () => {
  it('offers only the documents the user may read', () => {
    render(
      <EventIofExportCard
        eventId="race"
        can={allowing('results.read', 'startlist.read')}
      />
    );
    const buttons = screen.getAllByRole('button');
    expect(buttons.map(button => button.textContent)).toEqual([
      expect.stringContaining('Documents.start-list'),
      expect.stringContaining('Documents.result-list'),
    ]);
    expect(
      screen.getByText(/Pages.Event.Settings.IofExport.PrivacyHint/)
    ).toBeInTheDocument();
  });

  it('renders nothing without any export permission', () => {
    const { container } = render(
      <EventIofExportCard eventId="race" can={allowing('event.read')} />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('downloads the document as an XML file', async () => {
    mocks.getBlob.mockResolvedValue(new Blob(['<ResultList/>']));
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    render(
      <EventIofExportCard eventId="race" can={allowing('results.read')} />
    );
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(mocks.getBlob).toHaveBeenCalledWith(
      expect.stringMatching(/\/events\/race\/exports\/iof\/result-list\.xml$/)
    );
    click.mockRestore();
  });

  it('reports a failed download', async () => {
    mocks.getBlob.mockRejectedValue(new Error('Forbidden'));
    render(
      <EventIofExportCard eventId="race" can={allowing('courses.read')} />
    );
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Forbidden', variant: 'error' })
      )
    );
    expect(screen.getByRole('button')).not.toBeDisabled();
  });
});
