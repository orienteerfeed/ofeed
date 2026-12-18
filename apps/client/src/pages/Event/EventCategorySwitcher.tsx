import { cn } from '@/lib/utils';
import { Loader2 } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { ClassChips, ClassSelect } from './ClassSelect';

interface EventClass {
  id: number;
  name: string;
  length?: number;
  climb?: number;
}

interface EventCategorySwitcherProps {
  classes: EventClass[];
  selectedClass: number | null;
  onClassChange: (classId: number) => void;
  currentClass: EventClass;
  competitorsCount?: number | null;
  loading?: boolean;
  className?: string;
}

/** Category chips plus the full category sheet; takes a row of its own. */
export const EventCategorySwitcher: React.FC<EventCategorySwitcherProps> = ({
  classes,
  selectedClass,
  onClassChange,
  currentClass,
  competitorsCount,
  loading = false,
  className,
}) => {
  const { t } = useTranslation();

  return (
    <div
      className={cn(
        'no-print flex w-full min-w-0 basis-full items-center gap-2',
        className
      )}
    >
      <ClassChips
        classes={classes}
        selectedClass={selectedClass}
        onClassChange={onClassChange}
        className="flex-1"
      />

      {typeof competitorsCount === 'number' && (
        <div
          role="status"
          className="hidden shrink-0 items-center gap-2 text-sm text-ink-muted sm:flex"
        >
          <Loader2
            aria-hidden="true"
            className={`size-4 ${loading ? 'animate-spin' : 'opacity-0'}`}
          />
          <span className="tabular-nums">
            {competitorsCount}{' '}
            {t('Pages.Event.Tables.Competitors').toLowerCase()}
          </span>
        </div>
      )}

      <ClassSelect
        classes={classes}
        selectedClass={selectedClass}
        onClassChange={onClassChange}
        currentClass={currentClass}
      />
    </div>
  );
};
