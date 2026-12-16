import { fireEvent, render, screen, within } from '@testing-library/react';
import type { TFunction } from 'i18next';
import { describe, expect, it, vi } from 'vitest';
import en from '@/i18n/locales/en/translation.json';

const translate = (key: string, options?: Record<string, unknown>) => {
  const value = key
    .split('.')
    .reduce(
      (current: unknown, part) => (current as Record<string, unknown>)?.[part],
      en
    );
  if (typeof value !== 'string') return String(options?.defaultValue ?? key);
  return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
    String(options?.[name] ?? '')
  );
};
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: translate, i18n: { language: 'en' } }),
}));

import {
  escapeHtml,
  printReceipt,
  readAutoPrint,
  receiptHtml,
  writeAutoPrint,
} from '@/pages/Event/Readout/print-receipt';
import { receiptLines } from '@/pages/Event/Readout/receipt-layout';
import { formatDuration } from '@/pages/Event/Readout/readout-format';
import { ReadoutReceiptCard } from '@/pages/Event/Readout/ReadoutReceiptCard';
import type { ReadoutReceipt } from '@/pages/Event/Readout/useReadoutReceipt';

const receiptText = en.Pages.Readout.Receipt;
const T0 = Date.UTC(2026, 11, 12, 9, 0, 0);

function receipt(
  result: Partial<NonNullable<ReadoutReceipt['result']>> | null
): ReadoutReceipt {
  return {
    readoutId: 'r1',
    commandId: 'c1',
    transponderId: 'si:8001234',
    readAt: new Date(T0 + 1_900_000).toISOString(),
    readoutStatus: result ? 'ASSIGNED' : 'UNKNOWN_CARD',
    timeZone: 'Europe/Prague',
    rentalCard: false,
    competitor: result
      ? {
          id: 3,
          firstname: 'Klára',
          lastname: 'Janková',
          registration: 'ABC1234',
          bibNumber: 5,
          organisation: '<Club & Co>',
          className: 'DH14',
        }
      : null,
    result: result
      ? {
          status: 'OK',
          evaluatedStatus: 'OK',
          statusKept: false,
          resultsWritten: true,
          course: { id: 1, name: 'A', length: 3200, climb: 90 },
          startMs: T0,
          finishMs: T0 + 1_800_000,
          officialTimeMs: 1_800_000,
          position: 2,
          behindMs: 65_000,
          finishedCount: 9,
          splits: [
            {
              position: 1,
              controlCode: 31,
              punchTimeMs: T0 + 300_000,
              legMs: 300_000,
              cumulativeMs: 300_000,
              state: 'OK',
              place: 1,
              legPlace: 1,
              legLossMs: 0,
            },
            {
              position: 2,
              controlCode: 32,
              punchTimeMs: null,
              legMs: null,
              cumulativeMs: null,
              state: 'MISSING',
              place: null,
              legPlace: null,
              legLossMs: null,
            },
          ],
          finishLeg: { legMs: 120_000, legPlace: 3, legLossMs: 4_000 },
          lossToBestSplitsMs: 70_000,
          paceMsPerKm: 562_500,
          extraPunches: [{ controlCode: 99, timeMs: T0 + 600_000 }],
          reasons: [],
          ...result,
        }
      : null,
    card: {
      cardType: 'SIAC',
      battery: null,
      startMs: T0,
      finishMs: T0 + 1_800_000,
      checkMs: null,
      punches: [{ controlCode: 31, timeMs: T0 + 300_000 }],
    },
  };
}

const html = (value: ReadoutReceipt, eventName: string, paper: 80 | 58 = 80) =>
  receiptHtml(
    receiptLines(value, {
      t: translate as unknown as TFunction,
      eventName,
      language: 'en',
      paper,
    }),
    paper,
    receiptText.Title
  );

describe('ReadoutReceiptCard', () => {
  it('shows an OK result with time, place and splits', () => {
    const onPrint = vi.fn();
    render(<ReadoutReceiptCard receipt={receipt({})} onPrint={onPrint} />);
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('data-tone', 'success');
    expect(status).toHaveTextContent('OK');
    expect(status).toHaveTextContent('30:00');
    expect(status).toHaveTextContent('Place 2 of 9');
    expect(status).toHaveTextContent('+1:05');
    const splits = screen.getByRole('table', { name: receiptText.Splits });
    // Header, two controls and the leg to the finish.
    expect(within(splits).getAllByRole('row')).toHaveLength(4);
    expect(within(splits).getByText('+0:04')).toBeInTheDocument();
    expect(
      within(splits).getByText(receiptText.SplitState.MISSING)
    ).toBeInTheDocument();
    expect(screen.getByText('Extra punches: 99')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: receiptText.Print }));
    expect(onPrint).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole('button', { name: en.Pages.Readout.Void.Action })
    ).toBeNull();
  });

  it('shows and prints the check time of the card', () => {
    const value = receipt({});
    const checked: ReadoutReceipt = {
      ...value,
      card: value.card && { ...value.card, checkMs: T0 - 600_000 },
    };
    const { unmount } = render(<ReadoutReceiptCard receipt={checked} />);
    expect(screen.getByText(receiptText.Check).nextSibling).toHaveTextContent(
      '09:50:00'
    );
    unmount();
    expect(html(checked, 'Event')).toContain(`${receiptText.Check} 09:50:00`);

    // A card without a check punch shows a dash instead of a time.
    render(<ReadoutReceiptCard receipt={value} />);
    expect(screen.getByText(receiptText.Check).nextSibling).toHaveTextContent(
      '–'
    );
  });

  it('shows the rental card, battery, pace and loss to the best splits', () => {
    const value = receipt({});
    const { rerender } = render(
      <ReadoutReceiptCard
        receipt={{
          ...value,
          rentalCard: true,
          card: value.card && {
            ...value.card,
            battery: { voltageMv: 2350, low: true, batteryDate: null },
          },
        }}
      />
    );
    expect(screen.getByText(receiptText.RentalCard)).toBeInTheDocument();
    expect(screen.getByText('2.35 V – REPLACE')).toHaveClass(
      'text-destructive'
    );
    expect(screen.getByText('9:22 min/km')).toBeInTheDocument();
    expect(screen.getByText('+1:10')).toBeInTheDocument();
    rerender(<ReadoutReceiptCard receipt={value} />);
    expect(screen.queryByText(receiptText.Battery)).toBeNull();
    expect(screen.queryByText(receiptText.RentalCard)).toBeNull();
  });

  it('offers removing the readout when allowed', () => {
    const onVoid = vi.fn();
    render(<ReadoutReceiptCard receipt={receipt({})} onVoid={onVoid} />);
    fireEvent.click(
      screen.getByRole('button', { name: en.Pages.Readout.Void.Action })
    );
    expect(onVoid).toHaveBeenCalledTimes(1);
  });

  it('makes a fault and its reason obvious', () => {
    render(
      <ReadoutReceiptCard
        receipt={receipt({
          status: 'MissingPunch',
          evaluatedStatus: 'MissingPunch',
          position: null,
          reasons: [
            { code: 'MISSING_CONTROL', position: 2, controlCode: 32 },
            { code: 'MISSING_FINISH' },
          ],
        })}
      />
    );
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('data-tone', 'error');
    expect(status).toHaveTextContent(receiptText.Status.MissingPunch);
    expect(status).toHaveTextContent(
      'Control 32 is missing (no. 2 on the course)'
    );
    expect(status).toHaveTextContent(receiptText.Reasons.MISSING_FINISH);
  });

  it('explains a kept organizer status', () => {
    render(
      <ReadoutReceiptCard
        receipt={receipt({
          status: 'NotCompeting',
          evaluatedStatus: 'MissingPunch',
          statusKept: true,
          position: null,
          reasons: [{ code: 'STATUS_KEPT' }],
        })}
      />
    );
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('data-tone', 'neutral');
    expect(status).toHaveTextContent(receiptText.Status.NotCompeting);
    expect(status).toHaveTextContent(receiptText.Reasons.STATUS_KEPT);
    expect(status).toHaveTextContent('The card alone would give: Mispunch');
  });

  it('shows when the stored status differs from the card', () => {
    render(
      <ReadoutReceiptCard
        receipt={receipt({ status: 'Inactive', position: null })}
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'The card alone would give: OK'
    );
  });

  it('shows the card content of an unassigned card', () => {
    render(<ReadoutReceiptCard receipt={receipt(null)} />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Card 8001234 is not assigned to any competitor.'
    );
    expect(screen.getByText('Punches on the card: 31')).toBeInTheDocument();
  });
});

describe('receipt printing', () => {
  it('builds escaped receipt HTML with the page size of the receipt', () => {
    const value = receipt({
      status: 'MissingPunch',
      position: null,
      reasons: [{ code: 'MISSING_CONTROL', position: 2, controlCode: 32 }],
    });
    const output = html(value, 'Race <1>');
    // A page height is required: `size: 80mm auto` is not valid CSS.
    expect(output).toMatch(
      /@page \{ size: 80mm \d+\.\dmm; margin: 3mm 4mm; \}/
    );
    expect(output).toContain('Race &lt;1&gt;');
    expect(output).toContain('&lt;Club &amp; Co&gt;');
    expect(output).not.toContain('<Club');
    expect(output).toContain('Control 32 is missing (no. 2 on the course)');
    expect(output).toContain('<b>  2   32  MISSING</b>');
    expect(output).toContain('ABC1234');
    expect(html(value, 'Race', 58)).toMatch(/size: 58mm .*margin: 3mm 5mm/);
    expect(escapeHtml(`"'`)).toBe('&quot;&#39;');
  });

  it('prints through a hidden frame and removes it afterwards', () => {
    const listeners = new Map<string, () => void>();
    const view = {
      addEventListener: vi.fn((type: string, listener: () => void) =>
        listeners.set(type, listener)
      ),
      focus: vi.fn(),
      print: vi.fn(),
    };
    const frameDoc = { open: vi.fn(), write: vi.fn(), close: vi.fn() };
    const frame = {
      setAttribute: vi.fn(),
      style: {} as Record<string, string>,
      tabIndex: 0,
      contentWindow: view,
      contentDocument: frameDoc,
      remove: vi.fn(),
    };
    const doc = {
      createElement: vi.fn(() => frame),
      body: { appendChild: vi.fn() },
    } as unknown as Document;
    printReceipt('<!DOCTYPE html><p>receipt</p>', doc);
    expect(frame.style.width).toBe('0');
    expect(frameDoc.write).toHaveBeenCalledWith(
      '<!DOCTYPE html><p>receipt</p>'
    );
    expect(view.print).toHaveBeenCalledTimes(1);
    listeners.get('afterprint')?.();
    expect(frame.remove).toHaveBeenCalled();
  });

  it('reports a browser that cannot print from a frame', () => {
    const frame = {
      setAttribute: vi.fn(),
      style: {},
      contentWindow: null,
      contentDocument: null,
      remove: vi.fn(),
    };
    const doc = {
      createElement: () => frame,
      body: { appendChild: vi.fn() },
    } as unknown as Document;
    expect(() => printReceipt('<p></p>', doc)).toThrow(/not available/);
    expect(frame.remove).toHaveBeenCalled();
  });

  it('remembers the automatic printing choice and tolerates blocked storage', () => {
    window.localStorage.clear();
    expect(readAutoPrint(window.localStorage)).toBe(false);
    writeAutoPrint(window.localStorage, true);
    expect(readAutoPrint(window.localStorage)).toBe(true);
    const blocked = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      },
    } as unknown as Storage;
    expect(readAutoPrint(blocked)).toBe(false);
    expect(() => writeAutoPrint(blocked, true)).not.toThrow();
  });

  it('formats durations', () => {
    expect(formatDuration(65_400)).toBe('1:05');
    expect(formatDuration(3_725_000)).toBe('1:02:05');
    expect(formatDuration(null)).toBe('–');
    expect(formatDuration(-1)).toBe('–');
  });
});
