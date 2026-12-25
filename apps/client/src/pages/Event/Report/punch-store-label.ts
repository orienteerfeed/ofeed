import { parsePunchStorePayload } from '@repo/shared';
import type { TFunction } from 'i18next';

import type { ChangelogEntry } from '@/types/reportTable';

/**
 * Readable label for a `punch_store` entry. An unreadable value is returned unchanged, so the
 * report shows the stored data instead of hiding the row.
 */
export function withPunchStoreLabel(
  item: ChangelogEntry,
  t: TFunction,
  locale: string,
  timeZone: string
): ChangelogEntry {
  if (item.type !== 'punch_store') return item;
  const punch = parsePunchStorePayload(item.newValue);
  if (!punch) return item;

  const control =
    punch.controlCode === 0
      ? t('Pages.Event.Report.Punch.Start')
      : punch.controlCode === -1
        ? t('Pages.Event.Report.Punch.Finish')
        : punch.controlCode === -2
          ? t('Pages.Event.Report.Punch.Check')
          : t('Pages.Event.Report.Punch.Control', { code: punch.controlCode });

  return {
    ...item,
    newValueLabel: [
      control,
      new Date(punch.punchTime).toLocaleTimeString(locale, { timeZone }),
      t('Pages.Event.Report.Punch.Card', { card: punch.card }),
      t(
        punch.source === 'SRR'
          ? 'Pages.Event.Report.Punch.Radio'
          : 'Pages.Event.Report.Punch.Readout'
      ),
    ].join(' · '),
  };
}
