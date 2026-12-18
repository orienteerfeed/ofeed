import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { Bell, BellOff, Volume2, VolumeX } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  getNotificationSettings,
  saveNotificationSettings,
  type NotificationSettings,
} from '../../lib/notificationSettings';

interface ToggleProps {
  label: string;
  pressed: boolean;
  onToggle: () => void;
  icon: React.ReactNode;
}

function SettingToggle({ label, pressed, onToggle, icon }: ToggleProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          aria-pressed={pressed}
          onClick={onToggle}
          className="size-9 text-ink hover:bg-sunk aria-[pressed=false]:text-ink-muted"
        >
          {icon}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        <p>{label}</p>
      </TooltipContent>
    </Tooltip>
  );
}

/** Per-device sound (winner announcements) and push notification toggles. */
export const NotificationControlPanel: React.FC = () => {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<NotificationSettings>(
    getNotificationSettings
  );

  useEffect(() => {
    saveNotificationSettings(settings);
  }, [settings]);

  const toggleSound = (): void => {
    setSettings(prev => ({
      ...prev,
      general: { ...prev.general, sound: !prev.general.sound },
    }));
  };

  const toggleNotifications = (): void => {
    setSettings(prev => ({
      ...prev,
      general: { ...prev.general, push: !prev.general.push },
    }));
  };

  return (
    <TooltipProvider>
      <div className="inline-flex items-center gap-0.5">
        <SettingToggle
          label={t('Pages.Event.Notifications.Sound')}
          pressed={settings.general.sound}
          onToggle={toggleSound}
          icon={
            settings.general.sound ? (
              <Volume2 aria-hidden="true" />
            ) : (
              <VolumeX aria-hidden="true" />
            )
          }
        />
        <SettingToggle
          label={t('Pages.Event.Notifications.Push')}
          pressed={settings.general.push}
          onToggle={toggleNotifications}
          icon={
            settings.general.push ? (
              <Bell aria-hidden="true" />
            ) : (
              <BellOff aria-hidden="true" />
            )
          }
        />
      </div>
    </TooltipProvider>
  );
};
