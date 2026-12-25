import { CircleAlert, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import { RuleHelp } from './RuleMark';
import type { StartListRevision } from './start-list.gql';
import { toneOf } from './start-list.rules';
import { nameOf } from './start-list.utils';

const VISIBLE_FINDINGS = 10;
const VISIBLE_NAMES = 5;

/** Rule findings of a revision, the blocking ones first. */
export function StartListFindings({
  revision,
}: {
  revision: StartListRevision;
}) {
  const { t, i18n } = useTranslation();
  const [all, setAll] = useState(false);
  const { violations } = revision;
  if (violations.length === 0) {
    return (
      <p role="status" className="text-sm text-success">
        {t('Pages.StartList.Findings.None')}
      </p>
    );
  }
  const classNames = new Map(
    revision.classes.map(item => [item.classId, item.className])
  );
  const corridorNames = new Map(
    revision.corridors.map(item => [item.id, item.name])
  );
  const people = new Map(
    [...revision.starts, ...revision.unassigned].map(item => [
      item.competitorId,
      nameOf(item, t('Pages.StartList.Table.Unknown')),
    ])
  );
  const ordered = [...violations].sort(
    (a, b) => Number(b.blocking) - Number(a.blocking)
  );
  const shown = all ? ordered : ordered.slice(0, VISIBLE_FINDINGS);
  const subjects = (item: (typeof violations)[number]) => {
    const names = item.competitorIds.map(id => people.get(id) ?? `#${id}`);
    const more = names.length - VISIBLE_NAMES;
    return [
      item.classIds.map(id => classNames.get(id) ?? `#${id}`).join(', '),
      item.corridorIds
        .map(id =>
          t('Pages.StartList.Corridor', { name: corridorNames.get(id) ?? id })
        )
        .join(', '),
      names.slice(0, VISIBLE_NAMES).join(', ') + (more > 0 ? ` +${more}` : ''),
    ].filter(Boolean);
  };
  return (
    <section aria-labelledby="start-list-findings" className="space-y-2">
      <h2 id="start-list-findings" className="text-base font-bold text-ink">
        {t('Pages.StartList.Findings.Title', { count: violations.length })}
      </h2>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {shown.map((item, index) => {
          const Icon = item.blocking ? CircleAlert : TriangleAlert;
          return (
            <li
              key={index}
              className={cn(
                'flex gap-3 px-3 py-2 text-sm',
                toneOf(item.code, item.blocking).row
              )}
            >
              <Icon
                aria-hidden="true"
                className={
                  item.blocking
                    ? 'mt-0.5 size-4 shrink-0 text-error'
                    : 'mt-0.5 size-4 shrink-0 text-warning'
                }
              />
              <div className="min-w-0">
                <p className="font-medium text-ink">
                  <span className="text-ink-muted">
                    {t(
                      `Pages.StartList.Findings.${item.blocking ? 'Blocking' : 'Warning'}`
                    )}
                    {': '}
                  </span>
                  {t(`Pages.StartList.Codes.${item.code}`, {
                    defaultValue: item.code,
                  })}{' '}
                  <RuleHelp code={item.code} fallback={item.message} />
                </p>
                <p className="text-ink-muted">{subjects(item).join(' · ')}</p>
                {/* The server explains in English only, with the numbers. */}
                <p
                  lang="en"
                  className="text-xs text-ink-muted"
                  hidden={!i18n.language.startsWith('en')}
                >
                  {[item.message, item.suggestion].filter(Boolean).join(' ')}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
      {shown.length < ordered.length && (
        <Button variant="outline" size="sm" onClick={() => setAll(true)}>
          {t('Pages.StartList.Findings.ShowAll', { count: ordered.length })}
        </Button>
      )}
    </section>
  );
}
