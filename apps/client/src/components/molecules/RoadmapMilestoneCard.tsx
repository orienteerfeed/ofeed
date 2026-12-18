import { ProgressBar } from '@/components/atoms/ProgressBar';
import { formatMilestoneDate, safeHttpUrl } from '@/lib/feedback/format';
import { milestoneProgress, type RoadmapMilestone } from '@repo/shared';
import { Calendar, CalendarCheck, ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export type RoadmapColumnKey = 'now' | 'next' | 'done';

export interface RoadmapMilestoneCardProps {
  milestone: RoadmapMilestone;
  column: RoadmapColumnKey;
}

/** One GitHub milestone: title and description as written, due date, progress. */
export function RoadmapMilestoneCard({
  milestone,
  column,
}: RoadmapMilestoneCardProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const progress = milestoneProgress(milestone);
  const percent = Math.round(progress * 100);
  const total = milestone.openIssues + milestone.closedIssues;
  const url = safeHttpUrl(milestone.url);

  let dateLabel: string;
  if (column === 'done' && milestone.closedAt) {
    dateLabel = t('Pages.Roadmap.Card.Released', {
      date: formatMilestoneDate(milestone.closedAt, locale),
    });
  } else if (milestone.dueOn) {
    dateLabel = t('Pages.Roadmap.Card.Due', {
      date: formatMilestoneDate(milestone.dueOn, locale),
    });
  } else {
    dateLabel = t('Pages.Roadmap.Card.NoDue');
  }
  const DateIcon = column === 'done' ? CalendarCheck : Calendar;

  return (
    <li
      data-testid="roadmap-card"
      className="rounded-xl border border-line bg-raised p-5"
    >
      <h3 className="text-[17px] font-bold leading-snug tracking-[-0.01em] text-ink">
        {milestone.title}
      </h3>
      <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-ink-muted">
        <DateIcon aria-hidden className="size-3.5" />
        {dateLabel}
      </p>
      {milestone.description ? (
        <p className="mt-3 line-clamp-3 whitespace-pre-line text-sm leading-relaxed text-ink-muted">
          {milestone.description}
        </p>
      ) : null}
      <div className="mt-4">
        <ProgressBar
          value={progress}
          label={t('Pages.Roadmap.Card.ProgressLabel', {
            title: milestone.title,
            percent,
          })}
        />
        <div className="mt-1.5 flex items-center justify-between text-xs text-ink-muted tabular-nums">
          <span>
            {total === 0
              ? t('Pages.Roadmap.Card.NoTasks')
              : t('Pages.Roadmap.Card.Tasks', {
                  closed: milestone.closedIssues,
                  total,
                })}
          </span>
          <span className="font-semibold text-ink">{percent} %</span>
        </div>
      </div>
      {url ? (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 inline-flex items-center gap-1.5 rounded-sm text-[13px] font-semibold text-ink underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t('Pages.Roadmap.Card.ViewOnGitHub')}
          <ExternalLink aria-hidden className="size-3.5" />
        </a>
      ) : null}
    </li>
  );
}
