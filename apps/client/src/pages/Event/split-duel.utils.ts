import { rankByTime } from './result-ranking.utils';
import {
  getLegTime,
  isValidSplitResultCompetitor,
} from './split-results.utils';

type Split = { controlCode: string; time: number | null };

type DuelCompetitor = {
  status: string;
  time?: number;
  splits: readonly Split[];
};

function positiveTime(time: number | null | undefined): number | null {
  return time != null && Number.isFinite(time) && time > 0 ? time : null;
}

function rankTimes(times: readonly (number | null)[]) {
  const entries = times.flatMap((time, column) =>
    time === null ? [] : [{ id: String(column), time }]
  );
  return entries.length >= 2 ? rankByTime(entries) : null;
}

export function buildSplitDuel(
  competitors: readonly DuelCompetitor[],
  courseCodes?: readonly string[]
) {
  const longest = competitors.reduce<readonly Split[]>(
    (longest, competitor) =>
      competitor.splits.length > longest.length ? competitor.splits : longest,
    []
  );
  const recordedCodes = longest.map(split => split.controlCode);
  const controlCodes =
    courseCodes?.length &&
    recordedCodes.every((code, index) => code === courseCodes[index])
      ? courseCodes
      : recordedCodes;

  const legs = Array.from({ length: controlCodes.length + 1 }, (_, index) => {
    const finish = index === controlCodes.length;
    const cumulativeTimes = competitors.map(competitor => {
      if (finish) {
        return isValidSplitResultCompetitor(competitor)
          ? positiveTime(competitor.time)
          : null;
      }
      const split = competitor.splits[index];
      return split?.controlCode === controlCodes[index]
        ? positiveTime(split?.time)
        : null;
    });
    const times = competitors.map(({ splits }, column) => {
      const cumulative = cumulativeTimes[column];
      if (cumulative == null) return null;
      const previous = splits[index - 1];
      if (index > 0 && previous?.controlCode !== controlCodes[index - 1])
        return null;
      if (!finish) return positiveTime(getLegTime(splits, index));
      const previousTime = index === 0 ? 0 : previous?.time;
      return splits.length === index && previousTime != null
        ? positiveTime(cumulative - previousTime)
        : null;
    });
    const legRanking = rankTimes(times);
    const cumulativeRanking = rankTimes(cumulativeTimes);
    const best = legRanking?.bestTime;
    return {
      controlCode: finish ? null : (controlCodes[index] ?? null),
      cells: times.map((time, column) => ({
        time,
        rank: legRanking?.rankById.get(String(column)),
        cumulativeTime: cumulativeTimes[column] ?? null,
        cumulativeRank: cumulativeRanking?.rankById.get(String(column)),
        loss: time !== null && best !== undefined ? (time - best) / best : null,
      })),
    };
  });

  const ranges = competitors.map((_, column) => {
    const losses = legs.flatMap(leg => {
      const loss = leg.cells[column]?.loss;
      return loss == null ? [] : [loss];
    });
    return { min: Math.min(...losses), max: Math.max(...losses) };
  });

  return legs.map(leg => ({
    ...leg,
    cells: leg.cells.map((cell, column) => {
      const range = ranges[column]!;
      return {
        ...cell,
        largestLoss:
          cell.loss !== null &&
          cell.loss > 0 &&
          cell.loss === range.max &&
          range.min < range.max,
      };
    }),
  }));
}
