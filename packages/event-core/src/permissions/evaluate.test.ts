import { describe, expect, it } from 'vitest';

import {
  canAssignEventRole,
  canAssignOrganizationRole,
  canInEvent,
  canInOrganization,
  type AuthorizationSubject,
  type EventScope,
} from './evaluate.js';
import { EVENT_PERMISSIONS, EVENT_ROLES, EVENT_ROLE_PERMISSIONS } from './registry.js';

function subject(partial: Partial<AuthorizationSubject>): AuthorizationSubject {
  return {
    userId: 1,
    platformRole: 'USER',
    organizationRoles: {},
    eventRoles: {},
    ...partial,
  };
}

const orgEvent: EventScope = { eventId: 'e1', organizationId: 'o1' };
const otherOrgEvent: EventScope = { eventId: 'e2', organizationId: 'o2' };
const personalEvent: EventScope = { eventId: 'e3', organizationId: null };

describe('permission evaluation', () => {
  it('denies by default', () => {
    for (const permission of EVENT_PERMISSIONS) {
      expect(canInEvent(subject({}), orgEvent, permission).allowed).toBe(false);
    }
  });

  it('a starter cannot manage organization finances', () => {
    const starter = subject({ eventRoles: { e1: ['STARTER'] } });
    expect(canInOrganization(starter, 'o1', 'organization.finance.manage').allowed).toBe(false);
    expect(canInEvent(starter, orgEvent, 'start.record').allowed).toBe(true);
  });

  it('a cashdesk operator cannot approve official results', () => {
    const cashier = subject({ eventRoles: { e1: ['CASHDESK_OPERATOR'] } });
    expect(canInEvent(cashier, orgEvent, 'results.approve').allowed).toBe(false);
    expect(canInEvent(cashier, orgEvent, 'payments.collect').allowed).toBe(true);
    expect(canInEvent(cashier, orgEvent, 'payments.refund.limited').allowed).toBe(true);
    expect(canInEvent(cashier, orgEvent, 'payments.refund').allowed).toBe(false);
  });

  it('the race office and the cash desk open the cash desk before they enter anybody', () => {
    for (const role of ['EVENT_OFFICE', 'CASHDESK_OPERATOR'] as const) {
      const staff = subject({ eventRoles: { e1: [role] } });
      for (const permission of [
        'payments.collect',
        'cashdesk.close',
        'entries.create',
        'entries.update',
        'competitors.update',
        'competitors.cards.assign',
      ] as const) {
        expect(canInEvent(staff, orgEvent, permission).allowed).toBe(true);
      }
      expect(canInEvent(staff, orgEvent, 'cashdesk.optional').allowed).toBe(false);
    }
    expect(
      EVENT_ROLES.filter(role => EVENT_ROLE_PERMISSIONS[role].includes('cashdesk.optional'))
    ).toEqual(['OWNER', 'EVENT_DIRECTOR', 'TIMING']);
  });

  it('a finish operator cannot modify organization membership', () => {
    const finish = subject({ eventRoles: { e1: ['FINISH_OPERATOR'] }, organizationRoles: {} });
    expect(canInOrganization(finish, 'o1', 'organization.members.manage').allowed).toBe(false);
    expect(canInEvent(finish, orgEvent, 'event.members.manage').allowed).toBe(false);
  });

  it('isolates tenants: roles in one event or organization grant nothing in another', () => {
    const owner = subject({ eventRoles: { e1: ['OWNER'] }, organizationRoles: { o1: ['OWNER'] } });
    for (const permission of EVENT_PERMISSIONS) {
      expect(canInEvent(owner, otherOrgEvent, permission).allowed).toBe(false);
      expect(canInEvent(owner, personalEvent, permission).allowed).toBe(false);
    }
    expect(canInOrganization(owner, 'o2', 'organization.read').allowed).toBe(false);
  });

  it('organization membership alone grants no event access', () => {
    const member = subject({ organizationRoles: { o1: ['MEMBER'] } });
    expect(canInEvent(member, orgEvent, 'event.read').allowed).toBe(false);
  });

  it('organization event managers manage staff but not operations', () => {
    const manager = subject({ organizationRoles: { o1: ['EVENT_MANAGER'] } });
    expect(canInEvent(manager, orgEvent, 'event.members.manage').allowed).toBe(true);
    expect(canInEvent(manager, orgEvent, 'payments.collect').allowed).toBe(false);
    expect(canInEvent(manager, orgEvent, 'results.approve').allowed).toBe(false);
  });

  it('only the owner transfers ownership or deletes the event', () => {
    for (const role of EVENT_ROLES) {
      const has = EVENT_ROLE_PERMISSIONS[role].includes('event.ownership.transfer');
      expect(has).toBe(role === 'OWNER');
    }
  });

  it('platform admins can support but not operate events', () => {
    const admin = subject({ platformRole: 'ADMIN' });
    expect(canInEvent(admin, personalEvent, 'event.update').allowed).toBe(true);
    expect(canInEvent(admin, personalEvent, 'payments.collect').allowed).toBe(false);
  });
});

describe('privilege escalation', () => {
  it('never grants OWNER through role assignment', () => {
    const owner = subject({ eventRoles: { e1: ['OWNER'] } });
    expect(canAssignEventRole(owner, orgEvent, 'OWNER').allowed).toBe(false);
  });

  it('an owner or director can staff the event', () => {
    const director = subject({ eventRoles: { e1: ['EVENT_DIRECTOR'] } });
    expect(canAssignEventRole(director, orgEvent, 'REFEREE').allowed).toBe(true);
  });

  it('users without member management cannot assign roles', () => {
    const timing = subject({ eventRoles: { e1: ['TIMING'] } });
    expect(canAssignEventRole(timing, orgEvent, 'VIEWER').allowed).toBe(false);
  });

  it('only organization owners create organization owners', () => {
    const admin = subject({ organizationRoles: { o1: ['ADMINISTRATOR'] } });
    const owner = subject({ organizationRoles: { o1: ['OWNER'] } });
    expect(canAssignOrganizationRole(admin, 'o1', 'OWNER').allowed).toBe(false);
    expect(canAssignOrganizationRole(admin, 'o1', 'FINANCE_MANAGER').allowed).toBe(true);
    expect(canAssignOrganizationRole(owner, 'o1', 'OWNER').allowed).toBe(true);
  });
});
