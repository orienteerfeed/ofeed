import { MockedProvider } from '@apollo/client/testing/react';
import type { MockLink } from '@apollo/client/testing';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { OrganizationForm } from '@/pages/Organizer/OrganizationForm';
import { EMPTY_ORGANIZATION_FORM } from '@/pages/Organizer/organization-form';
import {
  BUSINESS_REGISTRY_LOOKUP,
  MY_CZECH_CLUB_PREFILL,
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

const record = {
  __typename: 'OrganizationPrefill',
  abbr: null,
  displayName: 'K.O.B. Choceň',
  legalName: 'K.O.B. Choceň, z.s.',
  legalForm: 'Spolek',
  companyId: '15030237',
  taxId: null,
  street: 'Vostelčická 256',
  city: 'Choceň',
  postalCode: '56501',
  countryCode: 'CZ',
  email: null,
  phone: null,
  website: null,
};

const renderCreate = (mocks: MockLink.MockedResponse[]) =>
  render(
    <MockedProvider mocks={[countries, currencies, ...mocks]}>
      <OrganizationForm
        mode="create"
        initialValues={EMPTY_ORGANIZATION_FORM}
        onSubmit={vi.fn()}
        submitLabel="submit"
      />
    </MockedProvider>
  );

const input = (field: string) =>
  screen.getByLabelText(new RegExp(`Form\\.${field}$`));

describe('OrganizationForm prefill', () => {
  it('fills the user club and keeps typed values', async () => {
    renderCreate([
      {
        request: { query: MY_CZECH_CLUB_PREFILL },
        delay: 20,
        result: {
          data: {
            myCzechClubPrefill: {
              ...record,
              abbr: 'CHC',
              website: 'www.kobchocen.cz',
            },
          },
        },
      },
    ]);
    fireEvent.change(input('DisplayName'), { target: { value: 'My name' } });
    await waitFor(() => expect(input('Slug')).toHaveValue('chc'));
    expect(input('DisplayName')).toHaveValue('My name');
    expect(input('CompanyId')).toHaveValue('15030237');
    expect(input('Website')).toHaveValue('https://www.kobchocen.cz');
  });

  it('fills legal fields after a complete company ID', async () => {
    renderCreate([
      {
        request: { query: MY_CZECH_CLUB_PREFILL },
        result: { data: { myCzechClubPrefill: null } },
      },
      {
        request: {
          query: BUSINESS_REGISTRY_LOOKUP,
          variables: { companyId: '15030237' },
        },
        result: { data: { businessRegistryLookup: record } },
      },
    ]);
    fireEvent.change(input('CompanyId'), { target: { value: '15030237' } });
    await waitFor(() =>
      expect(input('LegalName')).toHaveValue('K.O.B. Choceň, z.s.')
    );
    expect(input('LegalForm')).toHaveValue('Spolek');
    expect(input('City')).toHaveValue('Choceň');
    expect(input('DisplayName')).toHaveValue('K.O.B. Choceň');
  });

  const myClub: MockLink.MockedResponse = {
    request: { query: MY_CZECH_CLUB_PREFILL },
    delay: 20,
    result: { data: { myCzechClubPrefill: { ...record, abbr: 'CHC' } } },
  };
  const unknown: MockLink.MockedResponse = {
    request: {
      query: BUSINESS_REGISTRY_LOOKUP,
      variables: { companyId: '99999999' },
    },
    result: { data: { businessRegistryLookup: null } },
  };

  it('drops the club values when another company ID is typed', async () => {
    renderCreate([myClub, unknown]);
    await waitFor(() => expect(input('Slug')).toHaveValue('chc'));
    fireEvent.change(input('CompanyId'), { target: { value: '99999999' } });
    expect(input('CompanyId')).toHaveValue('99999999');
    for (const field of ['Slug', 'DisplayName', 'LegalName', 'City'])
      expect(input(field)).toHaveValue('');
  });

  it('drops prefilled values once the company ID is cleared or partial', async () => {
    renderCreate([myClub]);
    await waitFor(() => expect(input('Slug')).toHaveValue('chc'));
    for (const value of ['1503023', '']) {
      fireEvent.change(input('CompanyId'), { target: { value } });
      expect(input('CompanyId')).toHaveValue(value);
      for (const field of ['Slug', 'DisplayName', 'LegalName', 'City'])
        expect(input(field)).toHaveValue('');
    }
    // Typing the own club's ID again brings the whole club record back.
    fireEvent.change(input('CompanyId'), { target: { value: '15030237' } });
    expect(input('Slug')).toHaveValue('chc');
    expect(input('LegalName')).toHaveValue('K.O.B. Choceň, z.s.');
  });

  it('ignores a late club answer once another company is typed', async () => {
    renderCreate([myClub, unknown]);
    fireEvent.change(input('CompanyId'), { target: { value: '99999999' } });
    await new Promise(resolve => setTimeout(resolve, 60));
    expect(input('Slug')).toHaveValue('');
    expect(input('LegalName')).toHaveValue('');
  });
});
