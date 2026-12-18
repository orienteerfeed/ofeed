export const NOTIFICATION_STORAGE_KEY = 'notifications';
const NOTIFICATION_SETTINGS_CHANGED = 'ofeed:notification-settings-changed';

export interface NotificationSettings {
  general: {
    sound: boolean;
    push: boolean;
  };
  custom: {
    classes: Record<string, boolean>;
    competitors: Record<string, boolean>;
  };
}

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  general: { sound: true, push: true },
  custom: { classes: {}, competitors: {} },
};

/** A fresh copy of the defaults, so callers can never mutate the shared object. */
const createDefaultNotificationSettings = (): NotificationSettings => ({
  general: { ...DEFAULT_NOTIFICATION_SETTINGS.general },
  custom: {
    classes: { ...DEFAULT_NOTIFICATION_SETTINGS.custom.classes },
    competitors: { ...DEFAULT_NOTIFICATION_SETTINGS.custom.competitors },
  },
});

/**
 * Retrieves notification settings from local storage.
 */
export const getNotificationSettings = (): NotificationSettings => {
  if (typeof window === 'undefined') {
    return createDefaultNotificationSettings();
  }

  try {
    const storedSettings = localStorage.getItem(NOTIFICATION_STORAGE_KEY);
    if (!storedSettings) {
      return createDefaultNotificationSettings();
    }

    const parsedSettings = JSON.parse(storedSettings);

    // Validate and merge with default settings to ensure all properties exist
    return {
      general: {
        ...DEFAULT_NOTIFICATION_SETTINGS.general,
        ...parsedSettings.general,
      },
      custom: {
        classes: { ...parsedSettings.custom?.classes },
        competitors: { ...parsedSettings.custom?.competitors },
      },
    };
  } catch (error) {
    console.error(
      'Error parsing notification settings from localStorage:',
      error
    );
    return createDefaultNotificationSettings();
  }
};

/**
 * Saves notification settings to local storage.
 */
export const saveNotificationSettings = (
  settings: NotificationSettings
): void => {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    localStorage.setItem(NOTIFICATION_STORAGE_KEY, JSON.stringify(settings));
    window.dispatchEvent(new Event(NOTIFICATION_SETTINGS_CHANGED));
  } catch (error) {
    console.error('Error saving notification settings to localStorage:', error);
  }
};

/**
 * Notifies about settings changes from this tab and from other tabs
 * (for `useSyncExternalStore`).
 */
export const subscribeNotificationSettings = (
  onChange: () => void
): (() => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === NOTIFICATION_STORAGE_KEY) onChange();
  };
  window.addEventListener(NOTIFICATION_SETTINGS_CHANGED, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(NOTIFICATION_SETTINGS_CHANGED, onChange);
    window.removeEventListener('storage', onStorage);
  };
};

/**
 * Toggles a general setting (sound or push notifications).
 */
export const toggleNotificationSetting = (
  type: keyof NotificationSettings['general']
): NotificationSettings => {
  const settings = getNotificationSettings();
  settings.general[type] = !settings.general[type];
  saveNotificationSettings(settings);
  return settings;
};

/**
 * Toggles custom class notifications.
 */
export const toggleClassNotification = (
  className: string
): NotificationSettings => {
  const settings = getNotificationSettings();
  settings.custom.classes[className] = !settings.custom.classes[className];
  saveNotificationSettings(settings);
  return settings;
};

/**
 * Toggles custom competitor notifications.
 */
export const toggleCompetitorNotification = (
  competitorId: string
): NotificationSettings => {
  const settings = getNotificationSettings();
  settings.custom.competitors[competitorId] =
    !settings.custom.competitors[competitorId];
  saveNotificationSettings(settings);
  return settings;
};

/**
 * Checks if a specific class has notifications enabled.
 */
export const isClassNotificationEnabled = (className: string): boolean => {
  const settings = getNotificationSettings();
  return settings.custom.classes[className] ?? true; // Default to true if not specified
};

/**
 * Checks if a specific competitor has notifications enabled.
 */
export const isCompetitorNotificationEnabled = (
  competitorId: string
): boolean => {
  const settings = getNotificationSettings();
  return settings.custom.competitors[competitorId] ?? true; // Default to true if not specified
};

/**
 * Resets notification settings to defaults.
 */
export const resetNotificationSettings = (): NotificationSettings => {
  const defaults = createDefaultNotificationSettings();
  saveNotificationSettings(defaults);
  return defaults;
};
