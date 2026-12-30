import { MockedProvider } from '@apollo/client/testing/react';
import type { MockLink } from '@apollo/client/testing';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  ADD_ORGANIZER_BANK_ACCOUNT,
  ORGANIZER_BANK_ACCOUNTS,
  ORGANIZER_CURRENCIES,
  type OrganizerBankAccount,
} from '@/pages/Organizer/organizer.gql';
import {
  formatIban,
  OrganizationBankAccountsTab,
} from '@/pages/Organizer/OrganizationBankAccountsTab';

vi.mock('react-i18next', async () => {
  const { translate } = await import('./i18n-mock');
  return { useTranslation: () => ({ t: translate }) };
});

const account: OrganizerBankAccount = {
  id: 'acc',
  label: 'Club account',
  iban: 'CZ6508000000192000145399',
  bic: 'GIBACZPX',
  accountName: null,
  currency: 'CZK',
  isDefault: true,
};

const listMock = (
  accounts: OrganizerBankAccount[]
): MockLink.MockedResponse => ({
  request: {
    query: ORGANIZER_BANK_ACCOUNTS,
    variables: { organizationId: 'org' },
  },
  result: { data: { organizerBankAccounts: accounts } },
  maxUsageCount: Number.POSITIVE_INFINITY,
});

const currenciesMock: MockLink.MockedResponse = {
  request: { query: ORGANIZER_CURRENCIES },
  result: {
    data: {
      currencies: [
        {
          __typename: 'Currency',
          iso4217Alpha3: 'CZK',
          name: 'Czech koruna',
        },
      ],
    },
  },
  maxUsageCount: Number.POSITIVE_INFINITY,
};

function renderTab(mocks: MockLink.MockedResponse[], canManage = true) {
  return render(
    <MockedProvider mocks={[...mocks, currenciesMock]}>
      <OrganizationBankAccountsTab
        organizationId="org"
        canManage={canManage}
        defaultCurrency="CZK"
      />
    </MockedProvider>
  );
}

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('OrganizationBankAccountsTab', () => {
  it('formats IBANs in groups of four', () => {
    expect(formatIban('CZ6508000000192000145399')).toBe(
      'CZ65 0800 0000 1920 0014 5399'
    );
  });

  it('lists accounts and hides management for read-only finance access', async () => {
    renderTab([listMock([account])], false);
    expect(
      await screen.findByText('CZ65 0800 0000 1920 0014 5399')
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Pages.Organizer.BankAccounts.AddTitle')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /ArchiveAccount/ })
    ).not.toBeInTheDocument();
  });

  it('rejects an invalid account number and BIC without calling the server', async () => {
    renderTab([listMock([])]);
    await screen.findByText('Pages.Organizer.BankAccounts.Empty');

    fill('Pages.Organizer.BankAccounts.Label', 'Entries');
    fill('Pages.Organizer.BankAccounts.Account', 'CZ00 1234');
    fill('Pages.Organizer.BankAccounts.Bic', 'BAD');
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Organizer.BankAccounts.Add' })
    );

    expect(
      await screen.findByText('Pages.Organizer.Validation.Iban')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Organizer.Validation.Bic')
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText('Pages.Organizer.BankAccounts.Account')
    ).toHaveAttribute('aria-invalid', 'true');
  });

  it('converts a Czech account number to IBAN before saving', async () => {
    const add = vi.fn(() => ({
      data: {
        addOrganizerBankAccount: {
          ...account,
          id: 'new',
          label: 'Entries',
          isDefault: false,
          bic: null,
        },
      },
    }));
    renderTab([
      listMock([]),
      {
        request: {
          query: ADD_ORGANIZER_BANK_ACCOUNT,
          variables: {
            organizationId: 'org',
            label: 'Entries',
            account: 'CZ6508000000192000145399',
            bic: null,
            accountName: null,
            currency: 'CZK',
            isDefault: false,
          },
        },
        result: add,
      },
    ]);
    await screen.findByText('Pages.Organizer.BankAccounts.Empty');

    fill('Pages.Organizer.BankAccounts.Label', 'Entries');
    fill('Pages.Organizer.BankAccounts.Account', '19-2000145399/0800');
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Organizer.BankAccounts.Add' })
    );

    await waitFor(() => expect(add).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(
        screen.getByLabelText('Pages.Organizer.BankAccounts.Label')
      ).toHaveValue('')
    );
  });
});
