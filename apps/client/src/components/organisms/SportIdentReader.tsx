import { AlertCircle, CheckCircle2, Loader2, Usb } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { USBDevice } from '@/types/webusb';

type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

const STATUS_STYLES: Record<
  ConnectionStatus,
  { className: string; icon: typeof Usb }
> = {
  connected: {
    className: 'border-success/50 text-success',
    icon: CheckCircle2,
  },
  connecting: { className: 'border-info/50 text-info', icon: Loader2 },
  error: { className: 'border-error/50 text-error', icon: AlertCircle },
  disconnected: { className: 'border-line-strong text-ink-muted', icon: Usb },
};

export const SportIdentReader: React.FC = () => {
  const { t } = useTranslation();
  const [device, setDevice] = useState<USBDevice | null>(null);
  const [punchData, setPunchData] = useState<string | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [error, setError] = useState<string | null>(null);

  const connectReader = async (): Promise<void> => {
    try {
      setStatus('connecting');
      setError(null);

      if (!navigator.usb) {
        throw new Error(t('Organisms.SportIdentReader.Errors.NotSupported'));
      }

      const usbDevice = await navigator.usb.requestDevice({
        filters: [{ vendorId: 0x04d8 }],
      });

      await usbDevice.open();

      if (usbDevice.configuration === null) {
        await usbDevice.selectConfiguration(1);
      }

      await usbDevice.claimInterface(0);
      setDevice(usbDevice);
      setStatus('connected');

      listenToPunches(usbDevice);
    } catch (err) {
      const errorMessage =
        err instanceof Error
          ? err.message
          : t('Organisms.SportIdentReader.Status.Error');
      setError(errorMessage);
      setStatus('error');
    }
  };

  const listenToPunches = async (usbDevice: USBDevice): Promise<void> => {
    try {
      const result = await usbDevice.transferIn(1, 64);

      if (result.data && status === 'connected') {
        const decoder = new TextDecoder();
        const punch = decoder.decode(result.data).trim();
        if (punch) {
          setPunchData(punch);
        }
      }

      if (status === 'connected' && usbDevice.opened) {
        listenToPunches(usbDevice);
      }
    } catch (err) {
      console.error('Read error:', err);
      if (status === 'connected' && usbDevice.opened) {
        setTimeout(() => listenToPunches(usbDevice), 1000);
      }
    }
  };

  const disconnectReader = useCallback(async (): Promise<void> => {
    if (device?.opened) {
      try {
        await device.close();
      } catch (err) {
        console.error('Close error:', err);
      }
    }
    setDevice(null);
    setStatus('disconnected');
    setPunchData(null);
  }, [device]);

  // Close the device only on unmount. Depending on `disconnectReader` here
  // would run the previous cleanup on every connect and reset the status.
  const deviceRef = useRef<USBDevice | null>(null);
  useEffect(() => {
    deviceRef.current = device;
  }, [device]);
  useEffect(() => {
    return () => {
      const current = deviceRef.current;
      if (current?.opened) {
        current.close().catch((err: unknown) => {
          console.error('Close error:', err);
        });
      }
    };
  }, []);

  const statusStyle = STATUS_STYLES[status];
  const StatusIcon = statusStyle.icon;
  const statusKey =
    status === 'connected'
      ? 'Connected'
      : status === 'connecting'
        ? 'Connecting'
        : status === 'error'
          ? 'Error'
          : 'Disconnected';

  return (
    <div className="mx-auto max-w-md rounded-xl border border-line bg-raised p-6 text-ink">
      <h1 className="mb-4 text-2xl font-bold tracking-tight">
        {t('Organisms.SportIdentReader.Title')}
      </h1>

      <div
        role="status"
        className={cn(
          'mb-4 flex items-center gap-2 rounded-md border p-3 text-sm font-medium',
          statusStyle.className
        )}
      >
        <StatusIcon
          aria-hidden="true"
          className={cn('h-4 w-4', status === 'connecting' && 'animate-spin')}
        />
        <span>{t(`Organisms.SportIdentReader.Status.${statusKey}`)}</span>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 rounded-md border border-error/50 bg-live-soft p-3 text-sm text-ink"
        >
          <AlertCircle
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 text-error"
          />
          <span>{error}</span>
        </div>
      )}

      <div className="space-y-2">
        {status === 'disconnected' || status === 'error' ? (
          <Button
            type="button"
            onClick={connectReader}
            className="w-full"
            disabled={!navigator.usb}
          >
            {navigator.usb
              ? t('Organisms.SportIdentReader.Connect')
              : t('Organisms.SportIdentReader.NotSupported')}
          </Button>
        ) : (
          <Button
            type="button"
            variant="destructive"
            onClick={disconnectReader}
            className="w-full"
          >
            {t('Organisms.SportIdentReader.Disconnect')}
          </Button>
        )}
      </div>

      {punchData && (
        <div className="mt-6 rounded-xl border border-line bg-surface p-4">
          <h2 className="mb-2 text-lg font-semibold">
            {t('Organisms.SportIdentReader.LatestPunch')}
          </h2>
          <pre className="overflow-x-auto rounded-md border border-line bg-raised p-3 text-sm tabular-nums">
            {punchData}
          </pre>
        </div>
      )}
    </div>
  );
};
