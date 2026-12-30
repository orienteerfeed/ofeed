import { MockedProvider } from '@apollo/client/testing/react';
import type { MockLink } from '@apollo/client/testing';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { OrganizationForm } from '@/pages/Organizer/OrganizationForm';
import { EMPTY_ORGANIZATION_FORM } from '@/pages/Organizer/organization-form';
import {
  ORGANIZER_COUNTRIES,
  ORGANIZER_CURRENCIES,
} from '@/pages/Organizer/organizer.gql';

vi.mock('react-i18next', async () => {
  const { translate } = await import('./i18n-mock');
  return { useTranslation: () => ({ t: translate }) };
});

const countries: MockLink.MockedResponse = {
  request: { query: ORGANIZER_COUNTRIES },
  maxUsageCount: 2,
  result: {
    data: {
      countries: [
        { __typename: 'Country', countryCode: 'CZ', countryName: 'Czechia' },
        { __typename: 'Country', countryCode: 'SK', countryName: 'Slovakia' },
      ],
    },
  },
};

const currencies: MockLink.MockedResponse = {
  request: { query: ORGANIZER_CURRENCIES },
  result: {
    data: {
      currencies: [
        {
          __typename: 'Currency',
          iso4217Alpha3: 'CZK',
          name: 'Czech koruna',
        },
        { __typename: 'Currency', iso4217Alpha3: 'EUR', name: 'Euro' },
      ],
    },
  },
};

const renderForm = () => {
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  render(
    <MockedProvider mocks={[countries, currencies]}>
      <OrganizationForm
        mode="edit"
        initialValues={{
          ...EMPTY_ORGANIZATION_FORM,
          displayName: 'SK Brno',
          street: 'Street 1',
          city: 'Brno',
          postalCode: '60200',
        }}
        onSubmit={onSubmit}
        submitLabel="submit"
      />
    </MockedProvider>
  );
  return { onSubmit };
};

const select = (field: 'Country' | 'AddressCountry' | 'Currency') =>
  screen.getByRole('combobox', {
    name: new RegExp(`Form\\.${field}$`),
  });

async function pick(
  field: 'Country' | 'AddressCountry' | 'Currency',
  name: RegExp
) {
  fireEvent.keyDown(select(field), { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name }), {
    key: 'Enter',
  });
}

const submit = () =>
  fireEvent.click(screen.getByRole('button', { name: 'submit' }));

describe('OrganizationForm countries', () => {
  it('submits the countries picked from the list', async () => {
    const { onSubmit } = renderForm();

    // Wait for the list; until then only the stored code is offered.
    await waitFor(() => expect(select('Country')).toHaveTextContent('Česko'));
    await pick('AddressCountry', /Slovensko/);
    await pick('Country', /Slovensko/);
    submit();

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
      countryCode: 'SK',
      registeredAddress: { countryCode: 'SK' },
    });
  });

  it('allows clearing the default country', async () => {
    const { onSubmit } = renderForm();

    await pick('Country', /Form\.NoCountry/);
    submit();

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
      countryCode: null,
      registeredAddress: { countryCode: 'CZ' },
    });
  });

  it('submits the currency picked from the list', async () => {
    const { onSubmit } = renderForm();

    await waitFor(() => expect(select('Currency')).toHaveTextContent('CZK – '));
    await pick('Currency', /^EUR/);
    submit();

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
      defaultCurrency: 'EUR',
    });
  });
});
