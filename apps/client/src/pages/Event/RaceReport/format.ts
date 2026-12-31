import type { RaceReportLeg } from '@repo/shared';
import type { TFunction } from 'i18next';
import { formatSecondsToTime } from '@/lib/date';

export const EMPTY_VALUE = '—';

export const formatTime = (seconds: number | null) =>
  seconds === null ? EMPTY_VALUE : formatSecondsToTime(seconds);

export const formatLoss = (seconds: number | null) =>
  seconds === null
    ? EMPTY_VALUE
    : seconds > 0
      ? `+${formatSecondsToTime(seconds)}`
      : formatSecondsToTime(0);

export function controlLabel(t: TFunction, code: string): string {
  if (code === 'S') return t('Pages.Event.Splits.Start');
  if (code === 'F') return t('Pages.Event.Splits.Finish');
  return code;
}

export const legLabel = (
  t: TFunction,
  leg: Pick<RaceReportLeg, 'from' | 'to'>
) => `${controlLabel(t, leg.from)} → ${controlLabel(t, leg.to)}`;
