import { render, within } from '@testing-library/react';
import type { TFunction } from 'i18next';
import { describe, expect, it, vi } from 'vitest';
import { CategoryPrintReport } from '@/pages/Event/CategoryPrintReport';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ i18n: { language: 'cs' } }),
}));

const t = ((key: string, options?: Record<string, unknown>) =>
  options && 'count' in options
    ? `${key}:${String(options.count)}`
    : key) as unknown as TFunction;

const event = {
  name: 'CHC přebor 2026',
  date: '2026-11-15T09:15:00.000Z',
  location: 'Lasowka',
  country: { countryCode: 'CZ', countryName: 'Czech Republic' },
  organizer: 'K.O.B. Choceň',
  discipline: 'MIDDLE',
} as const;

describe('CategoryPrintReport', () => {
  it('prints an event header and a plain results table into <body>', () => {
    render(
      <CategoryPrintReport
        t={t}
        event={event as never}
        classInfo={{
          id: 1,
          name: 'H75C',
          length: 2500,
          climb: 80,
          controls: 12,
        }}
        className="H75C"
        showTimes
        showTimeLoss
        rows={[
          {
            id: '1',
            rank: '1.',
            name: 'Pospíšil Jaromír',
            club: 'UNITOP SKP Žďár nad Sázavou',
            start: '10:22:00',
            result: '34:08',
            loss: '',
            muted: false,
          },
          {
            id: '2',
            rank: '',
            name: 'Johnová Jana',
            club: 'OK Lokomotiva Pardubice',
            start: '10:30:00',
            result: 'Favorites.Status.MissingPunch',
            loss: '',
            muted: true,
          },
        ]}
      />
    );

    const report = document.body.querySelector<HTMLElement>(
      ':scope > [data-testid="category-print-report"]'
    );
    expect(report).not.toBeNull();
    expect(report).toHaveAttribute('aria-hidden', 'true');

    const scope = within(report as HTMLElement);
    expect(
      scope.getByRole('heading', {
        level: 1,
        name: 'CHC přebor 2026',
        hidden: true,
      })
    ).toBeInTheDocument();
    expect(scope.getByText(/Lasowka, Czech Republic/)).toBeInTheDocument();
    expect(scope.getByText(/2,5 km · 80 m/)).toBeInTheDocument();
    expect(scope.getByText('Pospíšil Jaromír')).toBeInTheDocument();
    expect(
      scope.getByText('Favorites.Status.MissingPunch').closest('tr')
    ).toHaveAttribute('data-muted', 'true');
    expect(scope.getAllByRole('row', { hidden: true })).toHaveLength(3);
    // QR code to this class's live results in the header.
    expect(
      (report as HTMLElement).querySelector('[data-testid="category-print-qr"]')
    ).not.toBeNull();
  });
});
