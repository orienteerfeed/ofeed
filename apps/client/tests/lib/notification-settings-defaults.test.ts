import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  getNotificationSettings,
  NOTIFICATION_STORAGE_KEY,
  resetNotificationSettings,
  toggleClassNotification,
  toggleCompetitorNotification,
  toggleNotificationSetting,
} from '@/lib/notificationSettings';

const PRISTINE = {
  general: { sound: true, push: true },
  custom: { classes: {}, competitors: {} },
};

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

// Regression for #710: the toggles mutated the shared defaults in place.
describe('notification defaults', () => {
  it('does not mutate the shared defaults when toggling from an empty store', () => {
    toggleNotificationSetting('sound');
    localStorage.clear();
    toggleClassNotification('H21');
    localStorage.clear();
    toggleCompetitorNotification('42');
    expect(DEFAULT_NOTIFICATION_SETTINGS).toEqual(PRISTINE);
  });

  it('returns a fresh copy when nothing is stored or storage is corrupt', () => {
    const first = getNotificationSettings();
    first.general.sound = false;
    expect(getNotificationSettings()).toEqual(PRISTINE);

    localStorage.setItem(NOTIFICATION_STORAGE_KEY, '{not json');
    const broken = getNotificationSettings();
    expect(broken).toEqual(PRISTINE);
    expect(broken).not.toBe(DEFAULT_NOTIFICATION_SETTINGS);
  });

  it('resets to pristine defaults after toggles', () => {
    toggleNotificationSetting('push');
    const reset = resetNotificationSettings();
    expect(reset).toEqual(PRISTINE);
    reset.general.push = false;
    expect(DEFAULT_NOTIFICATION_SETTINGS).toEqual(PRISTINE);
    expect(
      JSON.parse(localStorage.getItem(NOTIFICATION_STORAGE_KEY) ?? 'null')
    ).toEqual(PRISTINE);
  });
});
