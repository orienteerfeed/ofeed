import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';

import cs from '@/i18n/locales/cs/translation.json';
import de from '@/i18n/locales/de/translation.json';
import en from '@/i18n/locales/en/translation.json';
import es from '@/i18n/locales/es/translation.json';
import fr from '@/i18n/locales/fr/translation.json';
import ro from '@/i18n/locales/ro/translation.json';
import sv from '@/i18n/locales/sv/translation.json';
import {
  PAPER,
  receiptLines,
  wrapText,
  type PaperWidth,
} from '@/pages/Event/Readout/receipt-layout';
import { sampleReceipt } from '@/pages/Event/Readout/sample-receipt';
import type { ReadoutReceipt } from '@/pages/Event/Readout/useReadoutReceipt';

const locales = { cs, de, en, es, fr, ro, sv };

const translator = (messages: unknown) =>
  ((key: string, options?: Record<string, unknown>) => {
    const value = key
      .split('.')
      .reduce<unknown>(
        (current, part) => (current as Record<string, unknown>)?.[part],
        messages
      );
    if (typeof value !== 'string') return String(options?.defaultValue ?? key);
    return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
      String(options?.[name] ?? '')
    );
  }) as unknown as TFunction;

const render = (
  receipt: ReadoutReceipt,
  language: keyof typeof locales = 'en',
  paper: PaperWidth = 80,
  eventName = 'Forest Cup'
) =>
  receiptLines(receipt, {
    t: translator(locales[language]),
    eventName,
    language,
    paper,
  });
const texts = (lines: ReturnType<typeof render>) =>
  lines.map(line => line.spans.map(span => span.text).join(''));

describe('receiptLines', () => {
  it('prints the whole receipt on 80 mm', () => {
    expect(texts(render(sampleReceipt()))).toMatchInlineSnapshot(`
      [
        "Forest Cup",
        "------------------------------------------------",
        "Příkladná Žofie                          ABC0001",
        "D21                               4.20 km  120 m",
        "OK Ukázka",
        "Card 8123456 (SIAC)               Check 07:57:00",
        "RENTAL CARD",
        "Start 08:00:00                   Finish 08:31:20",
        "------------------------------------------------",
        "  1   31     3:05  (1)     3:05  (1)     +0:00",
        "  2   32    10:07  (3)     7:02  (4)     +0:38",
        "  3   45    14:41  (2)     4:34  (2)     +0:05",
        "  4  100    30:32  (2)    15:51  (3)     +1:02",
        "     Fin    31:20  (2)     0:48  (1)     +0:00",
        "------------------------------------------------",
        "OK 31:20",
        "Current place                            2 of 14",
        "Behind the leader                          +1:11",
        "Loss to best splits                        +1:45",
        "Pace                                 7:27 min/km",
        "Extra punches: 99",
        "SIAC battery                         2.98 V – OK",
        "------------------------------------------------",
        "May 17, 2026 08:32:55                      OFeed",
      ]
    `);
  });

  it('fits 58 mm paper', () => {
    expect(texts(render(sampleReceipt(), 'cs', 58))).toMatchInlineSnapshot(`
      [
        "Forest Cup",
        "--------------------------------",
        "Příkladná Žofie          ABC0001",
        "D21               4,20 km  120 m",
        "OK Ukázka",
        "Čip 8123456 (SIAC)",
        "          Kontrola čipu 07:57:00",
        "PŮJČENÝ ČIP",
        "Start 08:00:00      Cíl 08:31:20",
        "--------------------------------",
        " 1  31   3:05   3:05  (1)  +0:00",
        " 2  32  10:07   7:02  (4)  +0:38",
        " 3  45  14:41   4:34  (2)  +0:05",
        " 4 100  30:32  15:51  (3)  +1:02",
        "   Cíl  31:20   0:48  (1)  +0:00",
        "--------------------------------",
        "OK 31:20",
        "Průběžné pořadí          2. z 14",
        "Ztráta na prvního          +1:11",
        "Ztráta na nejlepší úseky   +1:45",
        "Tempo                7:27 min/km",
        "Ražení navíc: 99",
        "Baterie SIAC         2,98 V – OK",
        "--------------------------------",
        "17. 5. 2026 08:32:55       OFeed",
      ]
    `);
  });

  it.each(Object.keys(locales) as Array<keyof typeof locales>)(
    'never exceeds the paper width in %s',
    language => {
      for (const paper of [80, 58] as const) {
        const receipt = sampleReceipt();
        if (!receipt.competitor || !receipt.result) throw new Error('sample');
        receipt.competitor.lastname = 'Velmidlouhá-Nejdelšíprůměrná';
        receipt.competitor.firstname = 'Maxmiliána Alžběta';
        receipt.competitor.className = 'HD21-Open-Long';
        receipt.result.reasons = [
          { code: 'MISSING_CONTROL', position: 12, controlCode: 132 },
        ];
        receipt.result.splits = receipt.result.splits.map(split => ({
          ...split,
          position: 25,
          controlCode: 511,
          legMs: 3_725_000,
          cumulativeMs: 3_725_000,
          legLossMs: 3_725_000,
          place: 999,
          legPlace: 999,
        }));
        const { columns } = PAPER[paper];
        for (const line of render(receipt, language, paper, 'E'.repeat(99))) {
          const length = line.spans.reduce((n, s) => n + s.text.length, 0);
          expect(length).toBeLessThanOrEqual(
            line.large ? columns / 2 : columns
          );
        }
      }
    }
  );

  it('prints best splits in bold', () => {
    const lines = render(sampleReceipt());
    const row = lines.find(line => line.spans[0]?.text.includes(' 31 '));
    expect(row?.spans.map(span => Boolean(span.bold))).toEqual([
      false,
      true,
      true,
      true,
      false,
    ]);
  });

  it('marks a missing control and gives no place', () => {
    const receipt = sampleReceipt();
    if (!receipt.result) throw new Error('sample');
    const [first, second] = receipt.result.splits;
    if (!first || !second) throw new Error('sample');
    receipt.result = {
      ...receipt.result,
      status: 'MissingPunch',
      position: null,
      behindMs: null,
      lossToBestSplitsMs: null,
      splits: [
        first,
        {
          ...second,
          state: 'MISSING',
          cumulativeMs: null,
          legMs: null,
          place: null,
        },
      ],
      reasons: [{ code: 'MISSING_CONTROL', position: 2, controlCode: 32 }],
    };
    const lines = render(receipt);
    const output = texts(lines);
    expect(output).toContain('  2   32  MISSING');
    expect(output).toContain('Control 32 is missing (no. 2 on the course)');
    expect(output.join('\n')).not.toMatch(/Current place|Behind|Pace/);
    const status = lines.find(line => line.large);
    expect(status?.spans[0]?.bold).toBe(true);
  });

  it('warns about a low SIAC battery', () => {
    const receipt = sampleReceipt();
    if (!receipt.card) throw new Error('sample');
    receipt.card.battery = { voltageMv: 2350, low: null, batteryDate: null };
    const line = render(receipt).find(l =>
      l.spans[0]?.text.startsWith('SIAC battery')
    );
    expect(line?.spans[0]).toMatchObject({ bold: true });
    expect(line?.spans[0]?.text).toMatch(/2\.35 V – REPLACE$/);
  });

  it('prints the punches of a card without a competitor', () => {
    const receipt: ReadoutReceipt = {
      ...sampleReceipt(),
      competitor: null,
      result: null,
      rentalCard: false,
    };
    if (!receipt.card) throw new Error('sample');
    receipt.card = {
      ...receipt.card,
      battery: null,
      punches: [
        { controlCode: 31, timeMs: Date.UTC(2026, 4, 17, 8, 3, 5) },
        { controlCode: 32, timeMs: null },
      ],
    };
    const output = texts(render(receipt));
    expect(output).toContain('  1   31  08:03:05');
    expect(output).toContain('  2   32  –');
    expect(output).toContain('The card is not assigned to any competitor.');
    expect(output.join('\n')).not.toMatch(/RENTAL|battery/);
  });
});

describe('wrapText', () => {
  it('breaks between words and cuts longer words', () => {
    expect(wrapText('one two three', 7)).toEqual(['one two', 'three']);
    expect(wrapText('abcdefghij k', 4)).toEqual(['abcd', 'efgh', 'ij k']);
    expect(wrapText('  ', 4)).toEqual([]);
  });
});
