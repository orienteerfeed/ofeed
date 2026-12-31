import { useTranslation } from 'react-i18next';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { CrossClassCompetitor, CrossClassLeg } from '@repo/shared';
import { getSplitChartLineStyle } from './SplitChart';
import { competitorName, formatDifference } from './cross-class-duel.utils';

/** Cumulative difference to the reference over the legs everybody shares. */
export function CrossClassDuelChart({
  competitors,
  legs,
  legLabel,
}: {
  competitors: readonly CrossClassCompetitor[];
  legs: readonly CrossClassLeg[];
  legLabel: (leg: CrossClassLeg) => string;
}) {
  const { t } = useTranslation();
  const common = legs.filter(leg => leg.sharedByAll);

  if (common.length < 2 || competitors.length < 2) {
    return (
      <p className="text-sm text-muted-foreground">
        {t('Pages.Event.Splits.CrossClass.ChartInsufficient')}
      </p>
    );
  }

  const data = common.map((leg, index) => ({
    sequence: index + 1,
    label: legLabel(leg),
    ...Object.fromEntries(
      leg.cells.map(cell => [String(cell.competitorId), cell.cumulativeDiff])
    ),
  }));

  return (
    <figure className="space-y-2 rounded-lg border bg-card p-3">
      <figcaption className="space-y-1">
        <span className="block text-sm font-semibold">
          {t('Pages.Event.Splits.CrossClass.ChartTitle')}
        </span>
        <span className="block text-xs text-muted-foreground">
          {t('Pages.Event.Splits.CrossClass.ChartNote', {
            count: common.length,
          })}
        </span>
      </figcaption>
      <div className="h-[320px] w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={data}
            margin={{ top: 10, right: 10, left: 0, bottom: 5 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
            <XAxis
              dataKey="sequence"
              tick={{ fontSize: 10, fill: 'var(--ink-muted)' }}
              stroke="var(--line-strong)"
            />
            <YAxis
              reversed
              tick={{ fontSize: 10, fill: 'var(--ink-muted)' }}
              stroke="var(--line-strong)"
              tickFormatter={value => formatDifference(Number(value))}
            />
            <ReferenceLine y={0} stroke="var(--line-strong)" />
            <Tooltip
              contentStyle={{
                background: 'var(--raised)',
                border: '1px solid var(--line)',
                borderRadius: 6,
                fontSize: 12,
              }}
              labelFormatter={(sequence: unknown) =>
                data[Number(sequence) - 1]?.label ?? ''
              }
              formatter={(value: unknown) => formatDifference(Number(value))}
            />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            {competitors.map((competitor, index) => {
              const style = getSplitChartLineStyle(index);
              return (
                <Line
                  key={competitor.id}
                  dataKey={String(competitor.id)}
                  name={competitorName(competitor)}
                  type="linear"
                  stroke={style.color}
                  strokeDasharray={style.dash}
                  strokeWidth={1.5}
                  dot={{ r: 2 }}
                  activeDot={{ r: 4 }}
                  isAnimationActive={false}
                />
              );
            })}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
