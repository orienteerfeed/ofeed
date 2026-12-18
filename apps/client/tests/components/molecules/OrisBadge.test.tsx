import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { OrisBadge, OrisLogo } from '@/components/molecules/OrisBadge';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { provider?: string }) =>
      options?.provider ? `${key}:${options.provider}` : key,
  }),
}));

describe('OrisBadge', () => {
  it('links to the ORIS event in a new tab', () => {
    render(<OrisBadge externalEventId=" 9123 " />);
    const link = screen.getByRole('link', {
      name: 'Pages.Event.Detail.OpenInExternalSystem:ORIS',
    });
    expect(link).toHaveAttribute(
      'href',
      'https://oris.ceskyorientak.cz/Zavod?id=9123'
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('renders nothing without an event id', () => {
    const { container } = render(<OrisBadge externalEventId="  " />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('OrisLogo', () => {
  it('ships a light and a dark (negative) decorative variant', () => {
    const { container } = render(<OrisLogo />);
    const images = container.querySelectorAll('img');
    expect(images).toHaveLength(2);
    expect(
      [...images].map(image => image.getAttribute('data-variant'))
    ).toEqual(['light', 'dark']);
    for (const image of images) {
      expect(image).toHaveAttribute('alt', '');
      expect(image).toHaveAttribute('aria-hidden', 'true');
    }
    expect(images[0]?.getAttribute('src')).not.toEqual(
      images[1]?.getAttribute('src')
    );
  });
});
