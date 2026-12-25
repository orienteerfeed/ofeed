import { Printer, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';

import type { OverviewClash, OverviewSummary } from './start-list.overview';

const O = 'Pages.StartList.Overview';

/** Control code as shown; `course:<id>` stands for a course without controls. */
export function useControlLabel() {
  const { t } = useTranslation();
  return (control: string | null) =>
    control === null
      ? '–'
      : control.startsWith('course:')
        ? t(`${O}.ControlCourse`)
        : control;
}

/** A warning is a coloured icon and a text, so it survives black and white. */
export function Warning({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-xs font-medium text-warning">
      <TriangleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0" />
      <span className="text-ink">{children}</span>
    </p>
  );
}

export function ClashWarning({ clash }: { clash: OverviewClash }) {
  const { t } = useTranslation();
  const label = useControlLabel();
  return (
    <Warning>
      {t(`${O}.Warning.SameControl`, {
        control: label(clash.control),
        classes: clash.classNames.join(', '),
      })}
    </Warning>
  );
}

/** Counts of every kind of warning, or a word that there are none. */
export function OverviewSummaryBar({ summary }: { summary: OverviewSummary }) {
  const { t } = useTranslation();
  const entries = (
    [
      ['Overloaded', summary.overloaded],
      ['SameControl', summary.sameControl],
      ['Gaps', summary.gaps],
      ['Clubmates', summary.clubmates],
    ] as const
  ).filter(([, count]) => count > 0);
  if (entries.length === 0) {
    return (
      <p role="status" className="text-sm text-success">
        {t(`${O}.Summary.Clean`)}
      </p>
    );
  }
  return (
    <ul
      aria-label={t(`${O}.Warning.Label`)}
      className="flex flex-wrap gap-2 text-sm"
    >
      {entries.map(([key, count]) => (
        <li
          key={key}
          className="inline-flex items-center gap-1.5 rounded-md border border-warning/40 bg-warning/10 px-2.5 py-1 text-ink"
        >
          <TriangleAlert aria-hidden="true" className="size-4 text-warning" />
          {t(`${O}.Summary.${key}`, { count })}
        </li>
      ))}
    </ul>
  );
}

export function OverviewToolbar({
  id,
  onlyWarnings,
  onOnlyWarnings,
  onPrint,
}: {
  id: string;
  onlyWarnings: boolean;
  onOnlyWarnings: (value: boolean) => void;
  onPrint: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <Checkbox
          id={id}
          checked={onlyWarnings}
          onCheckedChange={value => onOnlyWarnings(value === true)}
        />
        <Label htmlFor={id}>{t(`${O}.OnlyWarnings`)}</Label>
      </div>
      <Button variant="outline" size="sm" onClick={onPrint}>
        <Printer aria-hidden="true" />
        {t(`${O}.Print`)}
      </Button>
    </div>
  );
}
