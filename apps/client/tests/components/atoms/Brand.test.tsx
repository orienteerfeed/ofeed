import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BrandLogo } from '../../../src/components/atoms/BrandLogo';
import { BrandSymbol } from '../../../src/components/atoms/BrandSymbol';
import {
  EventCover,
  GeneratedCover,
} from '../../../src/components/atoms/EventCover';
import { StatusBadge } from '../../../src/components/atoms/StatusBadge';
import { buildContours, fnv1a, mulberry32 } from '../../../src/lib/eventCover';

describe('BrandSymbol', () => {
  it('is decorative without a title', () => {
    const { container } = render(<BrandSymbol />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg?.querySelectorAll('path')).toHaveLength(2);
  });

  it('exposes an accessible name with a title', () => {
    render(<BrandSymbol title="OFeed" />);
    expect(screen.getByRole('img', { name: 'OFeed' })).toBeInTheDocument();
  });
});

describe('BrandLogo', () => {
  it('renders the OFEED wordmark next to the symbol', () => {
    render(<BrandLogo />);
    expect(screen.getByText('OFEED')).toBeVisible();
  });

  it('keeps the wordmark for screen readers when symbol only', () => {
    render(<BrandLogo symbolOnly size="lg" />);
    expect(screen.getByText('OFEED')).toHaveClass('sr-only');
  });
});

describe('StatusBadge', () => {
  it.each([
    'LIVE',
    'UPCOMING',
    'DONE',
    'DRAFT',
    'OFFLINE',
    'RECONNECTING',
  ] as const)('renders %s with a text label', status => {
    render(<StatusBadge status={status} label={`label-${status}`} />);
    const badge = screen.getByText(`label-${status}`);
    expect(badge).toHaveAttribute('data-status', status);
  });

  it('uses a pulsing dot instead of an icon for LIVE', () => {
    const { container } = render(<StatusBadge status="LIVE" label="Live" />);
    expect(container.querySelector('.animate-live-pulse')).not.toBeNull();
    expect(container.querySelector('svg')).toBeNull();
  });
});

describe('event cover generator', () => {
  it('hashes deterministically with FNV-1a', () => {
    expect(fnv1a('')).toBe(0x811c9dc5);
    expect(fnv1a('event-1')).toBe(fnv1a('event-1'));
    expect(fnv1a('event-1')).not.toBe(fnv1a('event-2'));
  });

  it('produces a repeatable mulberry32 sequence in [0, 1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 20; i += 1) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('returns the same contours for the same id and marks every fifth', () => {
    const first = buildContours('cmx8zit2w');
    const second = buildContours('cmx8zit2w');
    expect(second).toBe(first);
    expect(first.length).toBeGreaterThan(10);
    expect(first.filter(p => p.index)).toHaveLength(
      Math.floor(first.length / 5)
    );
    expect(first[4]?.index).toBe(true);
    expect(first[0]?.d.startsWith('M')).toBe(true);
    expect(buildContours('other-event')[0]?.d).not.toBe(first[0]?.d);
  });
});

describe('EventCover', () => {
  it('renders the generated cover without an image', () => {
    render(<EventCover eventId="e1" />);
    expect(screen.getByTestId('event-cover-generated')).toBeInTheDocument();
  });

  it('shows the image and falls back to the generated cover on error', () => {
    render(
      <EventCover eventId="e1" imageUrl="https://x.test/a.jpg" alt="Event" />
    );
    const img = screen.getByRole('img', { name: 'Event' });
    expect(screen.queryByTestId('event-cover-generated')).toBeNull();
    fireEvent.error(img);
    expect(screen.getByTestId('event-cover-generated')).toBeInTheDocument();
  });

  it('draws one path per contour', () => {
    const { container } = render(<GeneratedCover eventId="e2" />);
    expect(container.querySelectorAll('path')).toHaveLength(
      buildContours('e2').length
    );
  });
});
