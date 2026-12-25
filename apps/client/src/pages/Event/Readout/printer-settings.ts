import { z } from 'zod';

import {
  PRINTER_BAUD_RATES,
  PRINTER_DEFAULT_BAUD_RATE,
} from '@/lib/printing/serial-printer';

export const PRINTER_SETTINGS_STORAGE_KEY = 'ofeed.readout.printer';

/** Stored per browser: the printer stands next to the readout device. */
const printerSettingsSchema = z.object({
  /**
   * `browser`: printer of the system; `escpos`: directly over a serial port;
   * `network`: Epson ePOS-Print printer at `address`.
   */
  output: z.enum(['browser', 'escpos', 'network']),
  /** As typed by the operator. The default keeps settings stored before. */
  address: z.string().max(255).default(''),
  paper: z.union([z.literal(80), z.literal(58)]),
  /** Graphics print all accents; text is faster and has none. */
  mode: z.enum(['graphics', 'text']),
  baudRate: z.union(PRINTER_BAUD_RATES.map(rate => z.literal(rate))),
  cut: z.boolean(),
});
export type PrinterSettings = z.infer<typeof printerSettingsSchema>;

export const DEFAULT_PRINTER_SETTINGS: PrinterSettings = {
  output: 'browser',
  address: '',
  paper: 80,
  mode: 'graphics',
  baudRate: PRINTER_DEFAULT_BAUD_RATE,
  cut: true,
};

export function readPrinterSettings(
  storage: Storage | undefined
): PrinterSettings {
  try {
    const stored: unknown = JSON.parse(
      storage?.getItem(PRINTER_SETTINGS_STORAGE_KEY) ?? 'null'
    );
    const parsed = printerSettingsSchema.safeParse(stored);
    return parsed.success ? parsed.data : DEFAULT_PRINTER_SETTINGS;
  } catch {
    // Storage blocked or damaged: the browser print works without settings.
    return DEFAULT_PRINTER_SETTINGS;
  }
}

export function writePrinterSettings(
  storage: Storage | undefined,
  settings: PrinterSettings
): void {
  try {
    storage?.setItem(PRINTER_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage blocked: the choice lasts for this page only.
  }
}
