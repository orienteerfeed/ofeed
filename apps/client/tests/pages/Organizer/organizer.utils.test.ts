import { CombinedGraphQLErrors } from '@apollo/client';
import { describe, expect, it } from 'vitest';
import {
  changedOrganizationInput,
  EMPTY_ORGANIZATION_FORM,
  validateOrganizationForm,
} from '@/pages/Organizer/organization-form';
import {
  describeApiError,
  invitationAcceptUrl,
  isLastOwnerError,
  isSoleOwner,
  organizationCapabilities,
} from '@/pages/Organizer/organizer.utils';

const graphqlError = (extensions: Record<string, unknown>, message = 'boom') =>
  new CombinedGraphQLErrors({ errors: [{ message, extensions }] });

describe('describeApiError', () => {
  it.each([
    [{ code: 'NOT_FOUND', http: { status: 404 } }, 'notFound', 404],
    [{ code: 'FORBIDDEN', http: { status: 403 } }, 'forbidden', 403],
    [{ code: 'UNAUTHENTICATED' }, 'unauthenticated', null],
    [{ code: 'CONFLICT' }, 'conflict', null],
    [{ code: 'BAD_USER_INPUT', http: { status: 410 } }, 'other', 410],
  ])('classifies %j', (extensions, kind, status) => {
    expect(describeApiError(graphqlError(extensions))).toEqual({
      kind,
      message: 'boom',
      status,
    });
  });

  it('prefers the original message the server exposes in development', () => {
    const info = describeApiError(
      graphqlError(
        {
          code: 'INTERNAL_SERVER_ERROR',
          originalError: {
            message: 'Transfer ownership before the last owner leaves.',
          },
        },
        'Unexpected error.'
      )
    );
    expect(info.message).toBe(
      'Transfer ownership before the last owner leaves.'
    );
    expect(isLastOwnerError(info)).toBe(true);
  });

  it('keeps plain errors', () => {
    expect(describeApiError(new Error('offline'))).toEqual({
      kind: 'other',
      message: 'offline',
      status: null,
    });
  });
});

describe('organizer helpers', () => {
  it('detects the sole owner', () => {
    const members = [
      { userId: 1, roles: ['OWNER'] },
      { userId: 2, roles: ['MEMBER'] },
    ];
    expect(isSoleOwner(members, 1)).toBe(true);
    expect(isSoleOwner(members, 2)).toBe(false);
    expect(isSoleOwner([...members, { userId: 3, roles: ['OWNER'] }], 1)).toBe(
      false
    );
  });

  it('derives capabilities from organization roles', () => {
    expect(organizationCapabilities(['MEMBER'])).toEqual({
      update: false,
      archive: false,
      readMembers: false,
      manageMembers: false,
      assignOwner: false,
      readFinance: false,
      manageFinance: false,
      createEvents: false,
    });
    expect(organizationCapabilities(['ADMINISTRATOR'])).toMatchObject({
      update: true,
      manageMembers: true,
      assignOwner: false,
      archive: false,
    });
    expect(organizationCapabilities(['OWNER']).archive).toBe(true);
  });

  it('builds accept links with an encoded token', () => {
    expect(invitationAcceptUrl('event', 'a/b', 'https://ofeed.live')).toBe(
      'https://ofeed.live/organizer/invitations/event/a%2Fb'
    );
  });
});

describe('organization form', () => {
  it('requires a valid slug and complete address on create', () => {
    const result = validateOrganizationForm(
      {
        ...EMPTY_ORGANIZATION_FORM,
        slug: 'Bad Slug',
        displayName: 'SK Brno',
        street: 'Main 1',
      },
      'create'
    );
    expect(result).toEqual({
      ok: false,
      fields: { slug: true, city: true, postalCode: true },
    });
  });

  it('builds the input and sends only changed fields on edit', () => {
    const values = {
      ...EMPTY_ORGANIZATION_FORM,
      displayName: 'SK Brno',
      companyId: '12345678',
    };
    const previous = validateOrganizationForm(values, 'edit');
    const next = validateOrganizationForm(
      { ...values, email: 'info@example.test' },
      'edit'
    );
    if (!previous.ok || !next.ok) throw new Error('expected valid input');
    expect(next.input).not.toHaveProperty('slug');
    expect(changedOrganizationInput(next.input, previous.input)).toEqual({
      email: 'info@example.test',
    });
  });
});
