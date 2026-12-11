import {
  RoadmapMilestoneCard,
  type RoadmapColumnKey,
} from '@/components/molecules/RoadmapMilestoneCard';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useIsMobile } from '@/hooks/use-mobile';
import type { RoadmapColumns } from '@repo/shared';
import {
  CircleCheck,
  ListChecks,
  LoaderCircle,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';

const COLUMNS = [
  {
    key: 'now',
    icon: LoaderCircle,
    title: 'Pages.Roadmap.Column.Now',
    short: 'Pages.Roadmap.Column.NowShort',
    empty: 'Pages.Roadmap.Empty.Now',
  },
  {
    key: 'next',
    icon: ListChecks,
    title: 'Pages.Roadmap.Column.Next',
    short: 'Pages.Roadmap.Column.NextShort',
    empty: 'Pages.Roadmap.Empty.Next',
  },
  {
    key: 'done',
    icon: CircleCheck,
    title: 'Pages.Roadmap.Column.Done',
    short: 'Pages.Roadmap.Column.DoneShort',
    empty: 'Pages.Roadmap.Empty.Done',
  },
] as const satisfies ReadonlyArray<{
  key: RoadmapColumnKey;
  icon: LucideIcon;
  title: string;
  short: string;
  empty: string;
}>;

export interface RoadmapBoardProps {
  /** `null` while loading. */
  columns: RoadmapColumns | null;
}

function ColumnBody({
  column,
  columns,
}: {
  column: (typeof COLUMNS)[number];
  columns: RoadmapColumns;
}) {
  const { t } = useTranslation();
  const items = columns[column.key];
  if (items.length === 0) {
    return (
      <p
        data-testid={`roadmap-empty-${column.key}`}
        className="rounded-xl border border-dashed border-line px-5 py-8 text-center text-sm text-ink-muted"
      >
        {t(column.empty)}
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-4">
      {items.map(milestone => (
        <RoadmapMilestoneCard
          key={milestone.id}
          milestone={milestone}
          column={column.key}
        />
      ))}
    </ul>
  );
}

function LoadingBoard() {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      aria-label={t('Pages.Roadmap.Loading')}
      className="grid gap-6 md:grid-cols-3"
    >
      {COLUMNS.map(column => (
        <div key={column.key} className="space-y-4">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-44 w-full rounded-xl" />
          <Skeleton className="h-44 w-full rounded-xl" />
        </div>
      ))}
    </div>
  );
}

/** Three columns on desktop, a tab per column on mobile. */
export function RoadmapBoard({ columns }: RoadmapBoardProps) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();

  if (!columns) return <LoadingBoard />;

  if (isMobile) {
    return (
      <Tabs defaultValue="now">
        <TabsList className="grid h-11 w-full grid-cols-3">
          {COLUMNS.map(column => (
            <TabsTrigger key={column.key} value={column.key}>
              {t(column.short)}
              <span className="ml-1.5 text-xs font-normal tabular-nums text-ink-muted">
                {columns[column.key].length}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>
        {COLUMNS.map(column => (
          <TabsContent key={column.key} value={column.key} className="mt-4">
            <ColumnBody column={column} columns={columns} />
          </TabsContent>
        ))}
      </Tabs>
    );
  }

  return (
    <div className="grid items-start gap-6 md:grid-cols-3">
      {COLUMNS.map(column => {
        const Icon = column.icon;
        return (
          <section
            key={column.key}
            aria-labelledby={`roadmap-col-${column.key}`}
            data-testid={`roadmap-column-${column.key}`}
          >
            <h2
              id={`roadmap-col-${column.key}`}
              className="mb-4 flex items-center gap-2 border-b-2 border-ink pb-2.5 text-[15px] font-bold text-ink"
            >
              <Icon aria-hidden className="size-4" />
              {t(column.title)}
              <span className="text-sm font-normal tabular-nums text-ink-muted">
                {columns[column.key].length}
              </span>
            </h2>
            <ColumnBody column={column} columns={columns} />
          </section>
        );
      })}
    </div>
  );
}
