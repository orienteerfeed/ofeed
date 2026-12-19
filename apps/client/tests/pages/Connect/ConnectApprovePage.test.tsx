import { MockedProvider } from '@apollo/client/testing/react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  APPROVE_OPERATION_PROPOSAL,
  OPERATION_PROPOSAL,
  type OperationProposalView,
} from '@/pages/Connect/connect.graphql';
import {
  ConnectApprovePage,
  formatMoney,
} from '@/pages/Connect/ConnectApprovePage';

vi.mock('react-i18next', async () => {
  const { translate } = await import('../Organizer/i18n-mock');
  return { useTranslation: () => ({ t: translate, i18n: { language: 'en' } }) };
});
vi.mock('@/templates', () => ({
  MainPageLayout: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => (
    <a href="/e/evt-1">{children}</a>
  ),
}));

const base: OperationProposalView = {
  id: 'p-1',
  kind: 'ENTRY_ORDER_SUBMIT',
  status: 'PENDING',
  errorCode: null,
  resultRef: null,
  expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
  createdAt: new Date().toISOString(),
  clientName: 'Assistant',
  eventId: 'evt-1',
  eventName: 'Spring Cup',
  eventDate: '2027-04-10T00:00:00.000Z',
  eventLocation: 'Brno',
  contactEmail: 'ada@example.test',
  contactName: 'Ada Runner',
  paymentMethod: 'QR_PAYMENT',
  cards: [8123456, null],
  valid: true,
  problems: [],
  items: [
    {
      index: 0,
      classId: 1,
      className: 'H21',
      name: 'Ada Runner',
      fee: 200,
      cardRentalFee: null,
      startTime: null,
    },
    {
      index: 1,
      classId: 2,
      className: 'D21',
      name: 'Bea Runner',
      fee: 200,
      cardRentalFee: 50,
      startTime: null,
    },
  ],
  currency: 'CZK',
  subtotal: 450,
  discount: null,
  total: 450,
  cancelEntryId: null,
  cancelEntryPaid: null,
};

const proposalMock = (view: OperationProposalView) => ({
  request: { query: OPERATION_PROPOSAL, variables: { id: 'p-1' } },
  result: { data: { operationProposal: view } },
});

describe('ConnectApprovePage', () => {
  it('shows competitors, cards, fees and the total before approval', async () => {
    render(
      <MockedProvider mocks={[proposalMock(base)]}>
        <ConnectApprovePage proposalId="p-1" />
      </MockedProvider>
    );
    expect(await screen.findByText('Spring Cup')).toBeInTheDocument();
    const rows = screen.getAllByRole('row').map(row => row.textContent);
    expect(rows[1]).toContain('Ada Runner');
    expect(rows[1]).toContain('8123456');
    expect(rows[2]).toContain('Connector.Approve.NoCard');
    expect(rows[2]).toContain(formatMoney(250, 'CZK', 'en'));
    expect(
      screen.getByRole('button', {
        name: `Connector.Approve.ApproveOrder(${formatMoney(450, 'CZK', 'en')})`,
      })
    ).toBeEnabled();
  });

  it('reports the outcome returned by the server', async () => {
    const approve = {
      request: { query: APPROVE_OPERATION_PROPOSAL, variables: { id: 'p-1' } },
      result: {
        data: {
          approveOperationProposal: {
            status: 'INVALIDATED',
            resultRef: null,
            errorCode: 'PRICE_CHANGED',
          },
        },
      },
    };
    render(
      <MockedProvider
        mocks={[
          proposalMock(base),
          approve,
          proposalMock({
            ...base,
            status: 'INVALIDATED',
            errorCode: 'PRICE_CHANGED',
          }),
        ]}
      >
        <ConnectApprovePage proposalId="p-1" />
      </MockedProvider>
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: `Connector.Approve.ApproveOrder(${formatMoney(450, 'CZK', 'en')})`,
      })
    );
    await waitFor(() =>
      expect(
        screen.getByText(/Connector\.Approve\.Outcome\.INVALIDATED/)
      ).toHaveTextContent('Connector.Approve.Reasons.PRICE_CHANGED')
    );
    expect(
      screen.queryByRole('button', { name: /ApproveOrder/ })
    ).not.toBeInTheDocument();
  });

  it('offers no decision for an expired or invalid proposal', async () => {
    render(
      <MockedProvider
        mocks={[
          proposalMock({
            ...base,
            expiresAt: new Date(Date.now() - 1000).toISOString(),
          }),
        ]}
      >
        <ConnectApprovePage proposalId="p-1" />
      </MockedProvider>
    );
    expect(
      await screen.findByText('Connector.Approve.Outcome.EXPIRED')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('disables approval when the server reports problems', async () => {
    render(
      <MockedProvider
        mocks={[
          proposalMock({
            ...base,
            valid: false,
            problems: [{ code: 'CLASS_FULL', message: 'Class H21 is full.' }],
          }),
        ]}
      >
        <ConnectApprovePage proposalId="p-1" />
      </MockedProvider>
    );
    expect(await screen.findByText('Class H21 is full.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ApproveOrder/ })).toBeDisabled();
  });
});
