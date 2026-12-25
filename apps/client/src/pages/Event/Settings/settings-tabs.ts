import type { ParseKeys } from 'i18next';

/** Settings tab ids; they are the `?tab=` deep link values, keep them stable. */
export type SettingsTabId =
  | 'general'
  | 'source'
  | 'files'
  | 'classes'
  | 'courses'
  | 'timing'
  | 'devices'
  | 'services'
  | 'sync'
  | 'integrations'
  | 'team';

export interface SettingsTabContext {
  /** Event author, co-owner or administrator. */
  owner: boolean;
  canSeeTeam: boolean;
  canSeeTiming: boolean;
  canSeeSync: boolean;
  canSeeIntegrations: boolean;
  canEditCourses: boolean;
}

interface SettingsTab {
  id: SettingsTabId;
  labelKey: ParseKeys;
  visible: (ctx: SettingsTabContext) => boolean;
}

/**
 * One ordered list: the data source right after General, because it decides
 * what the rest of the settings may change. Visibility rules are those the
 * page had before the reorder.
 */
export const SETTINGS_TABS: readonly SettingsTab[] = [
  {
    id: 'general',
    labelKey: 'Pages.Event.Settings.Tabs.General',
    visible: c => c.owner,
  },
  {
    id: 'source',
    labelKey: 'Pages.Event.Settings.Tabs.DataSource',
    visible: c => c.canSeeTiming,
  },
  {
    id: 'files',
    labelKey: 'Pages.Event.Settings.Tabs.Files',
    visible: c => c.owner,
  },
  {
    id: 'classes',
    labelKey: 'Pages.Event.Settings.Tabs.Classes',
    visible: c => c.owner,
  },
  {
    id: 'courses',
    labelKey: 'Pages.Event.Settings.Tabs.Courses',
    visible: c => c.owner && c.canEditCourses,
  },
  {
    id: 'timing',
    labelKey: 'Pages.Event.Settings.Tabs.Timing',
    visible: c => c.canSeeTiming,
  },
  {
    id: 'devices',
    labelKey: 'Pages.Event.Settings.Tabs.Devices',
    visible: c => c.owner,
  },
  {
    id: 'services',
    labelKey: 'Pages.Event.Settings.Tabs.Services',
    visible: c => c.owner,
  },
  {
    id: 'sync',
    labelKey: 'Pages.Event.Settings.Tabs.Sync',
    visible: c => c.canSeeSync,
  },
  {
    id: 'integrations',
    labelKey: 'Pages.Event.Settings.Tabs.Integrations',
    visible: c => c.canSeeIntegrations,
  },
  {
    id: 'team',
    labelKey: 'Pages.Event.Settings.Tabs.Team',
    visible: c => c.canSeeTeam,
  },
];

export function visibleSettingsTabs(ctx: SettingsTabContext): SettingsTab[] {
  return SETTINGS_TABS.filter(tab => tab.visible(ctx));
}

/** The requested tab when visible, else the first visible one. */
export function resolveSettingsTab(
  requested: string | undefined,
  visible: readonly SettingsTab[]
): SettingsTabId | null {
  const match = visible.find(tab => tab.id === requested);
  return match?.id ?? visible[0]?.id ?? null;
}
