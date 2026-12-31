import type { RaceReportLeg } from '@repo/shared';
import { useTranslation } from 'react-i18next';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { controlLabel, formatLoss, legLabel } from './format';

const axisTick = { fontSize: 12, fill: 'currentColor' };
const tooltipStyle = {
  background: 'var(--raised)',
  border: '1px solid var(--line)',
  borderRadius: 6,
  fontSize: 12,
};

/** Visual summary only; the leg table is the accessible equivalent. */
export function LossChart({
  legs,
  topLossLegs,
  selectedLeg,
  onSelectLeg,
}: {
  legs: readonly RaceReportLeg[];
  topLossLegs: readonly number[];
  selectedLeg: number | null;
  onSelectLeg: (index: number) => void;
}) {
  const { t } = useTranslation();
  // Unknown stays null: no bar, and never a zero loss.
  const data = legs.map(leg => ({ ...leg, loss: leg.estimatedLoss }));
  return (
    <div
      role="img"
      aria-label={t('Pages.Event.PerformanceReport.LossChartLabel')}
      className="h-56 w-full text-ink-muted"
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="index" tick={axisTick} />
          <YAxis tick={axisTick} tickFormatter={formatLoss} width={48} />
          <Tooltip
            cursor={{ fill: 'var(--sunk)' }}
            contentStyle={tooltipStyle}
            filterNull={false}
            formatter={value => [
              formatLoss(typeof value === 'number' ? value : null),
              t('Pages.Event.PerformanceReport.EstimatedLoss'),
            ]}
            labelFormatter={index => {
              const leg = legs.find(entry => entry.index === Number(index));
              return leg ? `${leg.index}. ${legLabel(t, leg)}` : '';
            }}
          />
          <Bar
            dataKey="loss"
            isAnimationActive={false}
            // Bars without an estimate are not drawn, so the position among
            // the drawn ones is not the leg index.
            onClick={bar => onSelectLeg((bar.payload as RaceReportLeg).index)}
          >
            {data.map(leg => (
              <Cell
                key={leg.index}
                cursor="pointer"
                fill={
                  topLossLegs.includes(leg.index)
                    ? 'var(--course)'
                    : 'var(--ink-muted)'
                }
                stroke={leg.index === selectedLeg ? 'var(--ink)' : 'none'}
                strokeWidth={2}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** First place is at the top; missing positions stay gaps. */
export function ProgressionChart({ legs }: { legs: readonly RaceReportLeg[] }) {
  const { t } = useTranslation();
  const data = legs.map(leg => ({
    control: controlLabel(t, leg.to),
    position: leg.position,
  }));
  const lowest = Math.max(2, ...legs.map(leg => leg.position ?? 1));
  return (
    <div
      role="img"
      aria-label={t('Pages.Event.PerformanceReport.ProgressionChartLabel')}
      className="h-56 w-full text-ink-muted"
    >
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={data}
          margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
        >
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="control" tick={axisTick} />
          <YAxis
            reversed
            allowDecimals={false}
            domain={[1, lowest]}
            tick={axisTick}
            width={32}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={value => [
              `${value}.`,
              t('Pages.Event.PerformanceReport.Position'),
            ]}
          />
          <Line
            dataKey="position"
            stroke="var(--course)"
            strokeWidth={2}
            dot={{ r: 3 }}
            connectNulls={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
