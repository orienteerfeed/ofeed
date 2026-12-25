import { Plug, Printer, Unplug } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { printerOrigin } from '@/lib/printing/epos-printer';
import { PRINTER_BAUD_RATES } from '@/lib/printing/serial-printer';

import type { PrinterSettings } from './printer-settings';
import type { ReceiptPrinter } from './useReceiptPrinter';

const K = 'Pages.Readout.Printer';

const HINTS = {
  browser: 'HintBrowser',
  escpos: 'HintEscPos',
  network: 'HintNetwork',
} as const satisfies Record<PrinterSettings['output'], string>;

export interface PrinterSettingsPanelProps {
  printer: ReceiptPrinter;
  serialSupported: boolean;
}

/** Choice and connection of the receipt printer. */
export function PrinterSettingsPanel({
  printer,
  serialSupported,
}: PrinterSettingsPanelProps) {
  const { t } = useTranslation();
  const { settings, update, connected } = printer;
  const direct = settings.output === 'escpos';
  const network = settings.output === 'network';
  const addressValid = printerOrigin(settings.address) !== null;

  const select = <Key extends 'output' | 'paper' | 'mode' | 'baudRate'>(
    key: Key,
    label: string,
    options: ReadonlyArray<{ value: PrinterSettings[Key]; label: string }>,
    disabled = false
  ) => (
    <div className="grid gap-2">
      <Label htmlFor={`readout-printer-${key}`}>{label}</Label>
      <Select
        value={String(settings[key])}
        disabled={disabled}
        onValueChange={value => {
          const option = options.find(item => String(item.value) === value);
          if (option) update({ [key]: option.value });
        }}
      >
        <SelectTrigger id={`readout-printer-${key}`} className="min-w-32">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map(option => (
            <SelectItem key={String(option.value)} value={String(option.value)}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold">{t(`${K}.Title`)}</h3>
        {direct && (
          <Badge variant="outline" data-connected={connected}>
            {t(`${K}.${connected ? 'Connected' : 'Disconnected'}`)}
          </Badge>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        {select('output', t(`${K}.Output`), [
          { value: 'browser', label: t(`${K}.OutputBrowser`) },
          { value: 'escpos', label: t(`${K}.OutputEscPos`) },
          { value: 'network', label: t(`${K}.OutputNetwork`) },
        ])}
        {network && (
          <div className="grid gap-2">
            <Label htmlFor="readout-printer-address">{t(`${K}.Address`)}</Label>
            <Input
              id="readout-printer-address"
              className="h-9 w-56"
              value={settings.address}
              placeholder="192.168.1.50"
              maxLength={255}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={settings.address !== '' && !addressValid}
              onChange={event => update({ address: event.target.value })}
            />
          </div>
        )}
        {select('paper', t(`${K}.Paper`), [
          { value: 80, label: '80 mm' },
          { value: 58, label: '58 mm' },
        ])}
        {direct && (
          <>
            {select('mode', t(`${K}.Mode`), [
              { value: 'graphics', label: t(`${K}.ModeGraphics`) },
              { value: 'text', label: t(`${K}.ModeText`) },
            ])}
            {select(
              'baudRate',
              t('Pages.Readout.Station.BaudRate'),
              PRINTER_BAUD_RATES.map(rate => ({
                value: rate,
                label: String(rate),
              })),
              connected
            )}
          </>
        )}
        {(direct || network) && (
          <div className="flex h-9 items-center gap-2">
            <Switch
              id="readout-printer-cut"
              checked={settings.cut}
              onCheckedChange={cut => update({ cut })}
            />
            <Label htmlFor="readout-printer-cut">{t(`${K}.Cut`)}</Label>
          </div>
        )}
        {direct &&
          (connected ? (
            <Button variant="outline" onClick={() => void printer.disconnect()}>
              <Unplug aria-hidden="true" />
              {t(`${K}.Disconnect`)}
            </Button>
          ) : (
            <Button
              onClick={() => void printer.connect()}
              disabled={!serialSupported}
            >
              <Plug aria-hidden="true" />
              {t(`${K}.Connect`)}
            </Button>
          ))}
        <Button
          variant="outline"
          onClick={() => void printer.printSample()}
          disabled={(direct && !connected) || (network && !addressValid)}
        >
          <Printer aria-hidden="true" />
          {t(`${K}.TestPrint`)}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t(`${K}.${HINTS[settings.output]}`)}
      </p>
      {direct && !serialSupported && (
        <p className="text-sm text-muted-foreground">
          {t('Pages.Readout.Station.Unsupported')}
        </p>
      )}
    </div>
  );
}
