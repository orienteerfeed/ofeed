import { isSiacBatteryLow } from '@repo/event-core';
import type { TFunction } from 'i18next';

import {
  cardNumberFromTransponder,
  formatClock,
  formatDuration,
} from './readout-format';
import type { ReadoutReceipt } from './useReadoutReceipt';

const K = 'Pages.Readout.Receipt';

export type PaperWidth = 80 | 58;

/**
 * Printable area at 203 dpi (8 dots per mm) and columns of the 12-dot printer
 * font: 72 mm on 80 mm paper (Epson TM-T20 family), 48 mm on 58 mm paper.
 */
export const PAPER: Record<PaperWidth, { dots: number; columns: number }> = {
  80: { dots: 576, columns: 48 },
  58: { dots: 384, columns: 32 },
};

export interface ReceiptSpan {
  text: string;
  bold?: boolean;
}

/** One printed line; its spans never exceed the columns of the paper. */
export interface ReceiptLine {
  spans: ReceiptSpan[];
  /** Double width and height: half the columns. */
  large?: boolean;
}

export interface ReceiptLayoutOptions {
  t: TFunction;
  eventName: string;
  language: string;
  paper: PaperWidth;
}

/** Breaks text between words; a longer word is cut. */
export function wrapText(text: string, columns: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.trim().split(/\s+/)) {
    let rest = word;
    if (line && line.length + 1 + rest.length > columns) {
      lines.push(line);
      line = '';
    }
    while (rest.length > columns) {
      lines.push(rest.slice(0, columns));
      rest = rest.slice(columns);
    }
    line = line ? `${line} ${rest}` : rest;
  }
  if (line) lines.push(line);
  return lines;
}

/** M:SS with minutes over an hour, to fit the legs on narrow paper. */
function minutes(ms: number | null): string {
  if (ms === null) return '–';
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Lines of a split receipt, arranged as the receipts of QuickEvent and MeOS:
 * competitor, course, card, splits with places and losses, result, standing.
 * The same lines are printed by the browser and by a receipt printer.
 */
export function receiptLines(
  receipt: ReadoutReceipt,
  { t, eventName, language, paper }: ReceiptLayoutOptions
): ReceiptLine[] {
  const { columns } = PAPER[paper];
  const { competitor, result, card } = receipt;
  const cardNumber = cardNumberFromTransponder(receipt.transponderId);
  const lines: ReceiptLine[] = [];
  const number = (value: number, digits: number) =>
    new Intl.NumberFormat(language, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })
      .format(value)
      .replace(/\s/g, ' ');

  const add = (text: string, bold = false) => {
    for (const part of wrapText(text, columns)) {
      lines.push({ spans: [{ text: part, bold }] });
    }
  };
  /** Left and right text on one line, or on two when they do not fit. */
  const pair = (left: string, right: string, bold = false) => {
    if (!left || !right || left.length + right.length + 1 > columns) {
      add(left, bold);
      if (right) {
        for (const part of wrapText(right, columns)) {
          lines.push({ spans: [{ text: part.padStart(columns), bold }] });
        }
      }
      return;
    }
    const text = left + right.padStart(columns - left.length);
    lines.push({ spans: [{ text, bold }] });
  };
  const rule = () => lines.push({ spans: [{ text: '-'.repeat(columns) }] });
  const large = (text: string) => {
    for (const part of wrapText(text, Math.floor(columns / 2))) {
      lines.push({ spans: [{ text: part, bold: true }], large: true });
    }
  };
  const clock = (ms: number | null) => formatClock(ms, receipt.timeZone);

  add(eventName);
  rule();
  if (competitor) {
    pair(
      `${competitor.lastname} ${competitor.firstname}`,
      competitor.registration,
      true
    );
    const course = result?.course;
    pair(
      competitor.className,
      [
        course?.length
          ? t(`${K}.Length`, { value: number(course.length / 1000, 2) })
          : null,
        course?.climb ? t(`${K}.Climb`, { value: course.climb }) : null,
      ]
        .filter(Boolean)
        .join('  ')
    );
    if (competitor.organisation) add(competitor.organisation);
  }
  pair(
    [
      t(`${K}.CardOnly`, { card: cardNumber }),
      card?.cardType ? `(${card.cardType})` : '',
    ]
      .join(' ')
      .trim(),
    `${t(`${K}.Check`)} ${clock(card?.checkMs ?? null)}`
  );
  if (receipt.rentalCard) add(t(`${K}.RentalCard`).toUpperCase(), true);
  pair(
    `${t(`${K}.Start`)} ${clock(result?.startMs ?? card?.startMs ?? null)}`,
    `${t(`${K}.Finish`)} ${clock(result?.finishMs ?? card?.finishMs ?? null)}`
  );
  rule();

  const wide = paper === 80;
  const time = wide ? formatDuration : minutes;
  const place = (value: number | null) => (value === null ? '' : `(${value})`);
  const loss = (value: number | null) =>
    value === null ? '' : `+${time(value)}`;
  // 80 mm: 3+5+9+5+9+5+10 = 46; 58 mm: 2+4+7+8+5+6 = 32 without the place.
  const splitRow = (
    position: string,
    code: string,
    cumulativeMs: number | null,
    cumulativePlace: number | null,
    leg: {
      legMs: number | null;
      legPlace: number | null;
      legLossMs: number | null;
    },
    note: string | null
  ) => {
    const head = wide
      ? position.padStart(3) + code.padStart(5)
      : position.padStart(2) + code.padStart(4);
    if (note !== null) {
      const text = `${head}  ${note}`.slice(0, columns);
      lines.push({ spans: [{ text, bold: true }] });
      return;
    }
    const spans: ReceiptSpan[] = [
      { text: head + time(cumulativeMs).padStart(wide ? 9 : 7) },
    ];
    if (wide) {
      spans.push({
        text: place(cumulativePlace).padStart(5),
        bold: cumulativePlace === 1,
      });
    }
    spans.push(
      {
        text: time(leg.legMs).padStart(wide ? 9 : 7),
        bold: leg.legPlace === 1,
      },
      { text: place(leg.legPlace).padStart(5), bold: leg.legPlace === 1 },
      { text: loss(leg.legLossMs).padStart(wide ? 10 : 7) }
    );
    lines.push({ spans });
  };

  if (result && result.splits.length > 0) {
    for (const split of result.splits) {
      const fault = split.state === 'MISSING' || split.state === 'WRONG_ORDER';
      splitRow(
        `${split.position}`,
        `${split.controlCode}`,
        split.cumulativeMs,
        split.place,
        split,
        fault || split.cumulativeMs === null
          ? t(`${K}.SplitState.${split.state}`).toUpperCase()
          : null
      );
    }
    if (result.finishLeg) {
      splitRow(
        '',
        t(`${K}.FinishShort`),
        result.officialTimeMs,
        result.position,
        result.finishLeg,
        null
      );
    }
    rule();
  } else if (!result && card && card.punches.length > 0) {
    card.punches.forEach((punch, index) => {
      const row = String(index + 1).padStart(3);
      const code = String(punch.controlCode).padStart(5);
      lines.push({
        spans: [{ text: `${row}${code}  ${clock(punch.timeMs)}` }],
      });
    });
    rule();
  }

  if (result) {
    const status = t(`${K}.Status.${result.status}`, {
      defaultValue: result.status,
    });
    large(
      result.officialTimeMs === null
        ? status
        : `${status} ${formatDuration(result.officialTimeMs)}`
    );
    for (const reason of result.reasons) {
      add(
        t(`${K}.Reasons.${reason.code}`, {
          control: reason.controlCode ?? '',
          position: reason.position ?? '',
          defaultValue: reason.code,
        }),
        true
      );
    }
    if (result.position !== null) {
      pair(
        t(`${K}.Standing`),
        t(`${K}.StandingValue`, {
          position: result.position,
          // A manual result may have a place without a finish time.
          total: Math.max(result.finishedCount, result.position),
        }),
        true
      );
      pair(t(`${K}.Behind`), `+${formatDuration(result.behindMs ?? 0)}`, true);
      if (result.lossToBestSplitsMs !== null) {
        pair(
          t(`${K}.LossToBestSplits`),
          `+${formatDuration(result.lossToBestSplitsMs)}`
        );
      }
    }
    if (result.status === 'OK' && result.paceMsPerKm !== null) {
      pair(
        t(`${K}.Pace`),
        t(`${K}.PaceValue`, { value: formatDuration(result.paceMsPerKm) })
      );
    }
    if (result.extraPunches.length > 0) {
      add(
        t(`${K}.ExtraPunches`, {
          codes: result.extraPunches.map(punch => punch.controlCode).join(', '),
        })
      );
    }
  } else {
    add(t(`${K}.CardNotAssigned`), true);
  }

  const battery = card?.battery;
  if (battery) {
    const low = isSiacBatteryLow(battery);
    pair(t(`${K}.Battery`), batteryText(t, battery, language), low === true);
  }
  rule();
  const readAt = new Date(receipt.readAt);
  const date = new Intl.DateTimeFormat(language, {
    timeZone: receipt.timeZone,
    dateStyle: 'medium',
  })
    .format(readAt)
    .replace(/\s/g, ' ');
  pair(`${date} ${clock(readAt.getTime())}`, 'OFeed');
  return lines;
}

/** Voltage and verdict of a SIAC battery, e.g. "2.98 V – OK". */
export function batteryText(
  t: TFunction,
  battery: NonNullable<NonNullable<ReadoutReceipt['card']>['battery']>,
  language: string
): string {
  const low = isSiacBatteryLow(battery);
  return [
    battery.voltageMv === null
      ? null
      : `${new Intl.NumberFormat(language, {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(battery.voltageMv / 1000)} V`,
    low === null ? null : t(`${K}.${low ? 'BatteryLow' : 'BatteryOk'}`),
  ]
    .filter(Boolean)
    .join(' – ');
}
