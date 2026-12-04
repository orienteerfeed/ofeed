import type { Page } from '@playwright/test';

/** Event discovery tabs (cs labels; specs run the app with `mockApi`). */
export const HOME_TABS = {
  OVERVIEW: 'Přehled',
  UPCOMING: 'Plánované',
  RECENT: 'Nedávné',
  ALL: 'Všechny',
} as const;

export type HomeTab = keyof typeof HOME_TABS;

export class HomePage {
  constructor(private page: Page) {}

  async goto() {
    await this.page.goto('/');
  }

  getClaim() {
    return this.page.getByRole('heading', { level: 1 });
  }

  getEventsSection() {
    return this.page.getByRole('region', { name: 'Akce', exact: true });
  }

  getTab(name: HomeTab) {
    return this.getEventsSection().getByRole('tab', {
      name: HOME_TABS[name],
      exact: true,
    });
  }

  getEventCards() {
    return this.page.getByTestId('event-card');
  }

  async switchTab(name: HomeTab) {
    await this.getTab(name).click();
  }

  getNavbar() {
    return this.page.locator('header[data-navbar]');
  }

  getSearchDialog() {
    return this.page.locator('[role="dialog"]');
  }
}
