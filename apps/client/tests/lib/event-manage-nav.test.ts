import { describe, expect, it } from 'vitest';

import type { EventUiPermission } from '@/lib/event-access';
import { visibleManageItems } from '@/lib/event-manage-nav';

const office = (...granted: EventUiPermission[]) =>
  visibleManageItems('event-1', {
    owner: false,
    can: permission => granted.includes(permission),
  }).some(item => item.section === 'office');

describe('visibleManageItems', () => {
  it('shows the office to those who collect or may skip the cash desk', () => {
    expect(office('payments.collect')).toBe(true);
    expect(office('cashdesk.optional')).toBe(true);
    expect(office('competitors.read')).toBe(false);
  });
});
