import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CompetitorName } from '@/pages/Event/CompetitorName';

const competitor = { firstname: 'Marie', lastname: 'Špačková' };

describe('CompetitorName', () => {
  it('abbreviates the first name on mobile by default', () => {
    render(<CompetitorName competitor={competitor} />);

    expect(screen.getByText('Špačková M.')).toBeInTheDocument();
    expect(screen.getByText('Špačková Marie')).toHaveClass('hidden');
  });

  it('shows the full name everywhere when the table has room', () => {
    render(<CompetitorName competitor={competitor} fullOnMobile />);

    expect(screen.queryByText('Špačková M.')).toBeNull();
    expect(screen.getByText('Špačková Marie')).not.toHaveClass('hidden');
  });
});
