import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  eposDocument,
  EposPrinterError,
  printEpos,
  printerOrigin,
} from '@/lib/printing/epos-printer';
import { drawLines, escPosBitmap, escPosText } from '@/lib/printing/escpos';
import { SerialPrinter } from '@/lib/printing/serial-printer';

import { printReceipt, receiptHtml } from './print-receipt';
import {
  readPrinterSettings,
  writePrinterSettings,
  type PrinterSettings,
} from './printer-settings';
import { PAPER, receiptLines } from './receipt-layout';
import { sampleReceipt } from './sample-receipt';
import type { ReadoutReceipt } from './useReadoutReceipt';

const storage = (): Storage | undefined =>
  typeof window === 'undefined' ? undefined : window.localStorage;

/** Failures the operator can fix; others are shown with their code. */
const NETWORK_ERRORS: Record<
  string,
  'Unreachable' | 'Timeout' | 'NoPaper' | 'CoverOpen' | undefined
> = {
  UNREACHABLE: 'Unreachable',
  TIMEOUT: 'Timeout',
  EX_TIMEOUT: 'Timeout',
  EPTR_REC_EMPTY: 'NoPaper',
  EPTR_COVER_OPEN: 'CoverOpen',
};

export interface ReceiptPrinter {
  settings: PrinterSettings;
  update: (patch: Partial<PrinterSettings>) => void;
  /** Direct output only; the browser output is always available. */
  connected: boolean;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  /** Last failure; cleared by the next successful action. */
  error: string | null;
  /** Resolves false when the receipt was not printed; `error` says why. */
  print: (receipt: ReadoutReceipt) => Promise<boolean>;
  printSample: () => Promise<boolean>;
}

/**
 * Prints receipts through the browser, directly to an ESC/POS printer or to an
 * Epson printer on the network.
 */
export function useReceiptPrinter(eventName: string): ReceiptPrinter {
  const { t, i18n } = useTranslation();
  const [settings, setSettings] = useState(() =>
    readPrinterSettings(storage())
  );
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const printer = useRef<SerialPrinter | null>(null);
  /** Last network job: the printer takes one at a time. */
  const networkJob = useRef<Promise<void>>(Promise.resolve());

  /** Runs an action and keeps its failure for the page. */
  const attempt = useCallback(async (action: () => Promise<void>) => {
    try {
      await action();
      setError(null);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      return false;
    }
  }, []);

  const release = useCallback(async () => {
    const current = printer.current;
    printer.current = null;
    setConnected(false);
    await current?.close();
  }, []);

  useEffect(
    () => () => {
      // Leaving the page: a port that fails to close has nobody to tell.
      printer.current?.close().catch(() => undefined);
      printer.current = null;
    },
    []
  );

  const update = (patch: Partial<PrinterSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    writePrinterSettings(storage(), next);
  };

  const connect = async () => {
    await attempt(async () => {
      await release();
      try {
        printer.current = await SerialPrinter.request(settings.baudRate);
        setConnected(true);
      } catch (cause) {
        // Closing the port picker is a decision, not a failure.
        if (cause instanceof DOMException && cause.name === 'NotFoundError') {
          return;
        }
        throw cause;
      }
    });
  };

  const printToNetwork = async (body: string) => {
    const origin = printerOrigin(settings.address);
    if (origin === null) {
      throw new Error(t('Pages.Readout.Printer.AddressInvalid'));
    }
    const job = networkJob.current.then(() => printEpos(origin, body));
    // The failure belongs to this receipt; the next one is tried again.
    networkJob.current = job.catch(() => undefined);
    try {
      await job;
    } catch (cause) {
      if (!(cause instanceof EposPrinterError)) throw cause;
      const reason = NETWORK_ERRORS[cause.code] ?? 'Failed';
      throw new Error(
        t(`Pages.Readout.Printer.NetworkErrors.${reason}`, {
          code: cause.code,
        }),
        { cause }
      );
    }
  };

  const print = (receipt: ReadoutReceipt) =>
    attempt(async () => {
      const { output, paper, mode, cut } = settings;
      const lines = receiptLines(receipt, {
        t,
        eventName,
        language: i18n.language,
        paper,
      });
      if (output === 'browser') {
        printReceipt(
          receiptHtml(lines, paper, t('Pages.Readout.Receipt.Title'))
        );
        return;
      }
      if (output === 'network') {
        await printToNetwork(
          eposDocument(drawLines(lines, PAPER[paper].dots), { cut })
        );
        return;
      }
      if (!printer.current) {
        throw new Error(t('Pages.Readout.Printer.NotConnected'));
      }
      await printer.current.print(
        mode === 'text'
          ? escPosText(lines, { cut })
          : escPosBitmap(drawLines(lines, PAPER[paper].dots), { cut })
      );
    });

  return {
    settings,
    update,
    connected,
    connect,
    disconnect: async () => {
      await attempt(release);
    },
    error,
    print,
    printSample: () => print(sampleReceipt()),
  };
}
