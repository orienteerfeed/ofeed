import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import '../../utils/account-i18n';
import { externalLinks } from '@/lib/paths/externalLinks';

vi.mock('@/templates/MainPageLayout', () => ({
  MainPageLayout: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}));

const { AboutPage } = await import('@/pages/About/AboutPage');

describe('AboutPage', () => {
  it('renders the translated intro, key facts and capabilities', () => {
    render(<AboutPage />);
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Live data from orienteering events. In one place.',
      })
    ).toBeVisible();
    expect(screen.getByText('Open source · GPL v3')).toBeVisible();
    expect(screen.getByText('Import from ORIS and Eventor')).toBeVisible();
    const capabilities = screen
      .getByRole('heading', { name: 'What OFeed does' })
      .closest('section')!;
    expect(within(capabilities).getAllByRole('listitem')).toHaveLength(6);
    expect(screen.queryByText(/OrienteerFeed/)).toBeNull();
  });

  it('lists both authors with initials, role and GitHub link', () => {
    render(<AboutPage />);
    const authors = screen
      .getByRole('heading', { name: 'The people behind OFeed' })
      .closest('section')!;
    expect(
      within(authors).getByRole('heading', { name: 'Martin Křivda' })
    ).toBeInTheDocument();
    expect(within(authors).getByText('MK')).toBeInTheDocument();
    expect(within(authors).getByText('LK')).toBeInTheDocument();
    expect(
      within(authors).getByRole('link', { name: 'github.com/martinkrivda' })
    ).toHaveAttribute('href', 'https://github.com/martinkrivda');
    expect(
      within(authors).getByRole('link', { name: 'github.com/lukaskett' })
    ).toHaveAttribute('href', 'https://github.com/lukaskett');
    expect(
      within(authors).getByText(
        'Also contributed: David Duran, Jiri Rydel, Jan Sháněl and the translators on Weblate.'
      )
    ).toBeInTheDocument();
    expect(
      within(authors).getByRole('link', { name: 'All contributors on GitHub' })
    ).toHaveAttribute('href', `${externalLinks.github}/graphs/contributors`);
  });

  it('links to GitHub, Discord, support and help resources', () => {
    render(<AboutPage />);
    expect(screen.getByRole('link', { name: 'GitHub' })).toHaveAttribute(
      'href',
      externalLinks.github
    );
    expect(screen.getByRole('link', { name: 'Discord' })).toHaveAttribute(
      'href',
      externalLinks.discord
    );
    expect(
      screen
        .getAllByRole('link', { name: /Support the project/ })
        .every(link => link.getAttribute('href') === externalLinks.buyMeCoffee)
    ).toBe(true);
    expect(
      screen.getByRole('link', { name: /Troubleshooting/ })
    ).toHaveAttribute('href', `${externalLinks.github}/issues`);
    expect(screen.getByRole('link', { name: /Documentation/ })).toBeVisible();
  });
});
