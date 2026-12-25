import { describe, expect, it } from 'vitest';

import {
  resolveSettingsTab,
  visibleSettingsTabs,
  type SettingsTabContext,
} from '@/pages/Event/Settings/settings-tabs';

const all: SettingsTabContext = {
  owner: true,
  canSeeTeam: true,
  canSeeTiming: true,
  canSeeSync: true,
  canSeeIntegrations: true,
  canEditCourses: true,
};

describe('settings tabs', () => {
  it('orders the data source right after General', () => {
    expect(visibleSettingsTabs(all).map(tab => tab.id)).toEqual([
      'general',
      'source',
      'files',
      'classes',
      'courses',
      'timing',
      'devices',
      'services',
      'sync',
      'integrations',
      'team',
    ]);
  });

  it('keeps the visibility rules', () => {
    const staff = visibleSettingsTabs({
      ...all,
      owner: false,
      canSeeSync: false,
      canSeeIntegrations: false,
    }).map(tab => tab.id);
    expect(staff).toEqual(['source', 'timing', 'team']);
    expect(
      visibleSettingsTabs({ ...all, canEditCourses: false }).map(tab => tab.id)
    ).not.toContain('courses');
  });

  it('opens a deep-linked tab only when visible', () => {
    const tabs = visibleSettingsTabs({ ...all, owner: false });
    expect(resolveSettingsTab('team', tabs)).toBe('team');
    expect(resolveSettingsTab('general', tabs)).toBe('source');
    expect(resolveSettingsTab(undefined, tabs)).toBe('source');
    expect(resolveSettingsTab('x', [])).toBeNull();
  });
});
