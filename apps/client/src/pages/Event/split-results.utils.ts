type CompetitorResultLike = {
  status: string;
  time?: number;
};

export function hasNumericResultTime(
  value: number | undefined
): value is number {
  return typeof value === 'number' && !Number.isNaN(value);
}

export function isValidSplitResultCompetitor(
  competitor: CompetitorResultLike
): boolean {
  return competitor.status === 'OK' && hasNumericResultTime(competitor.time);
}

export function filterValidSplitResultCompetitors<
  T extends CompetitorResultLike,
>(competitors: readonly T[]): T[] {
  return competitors.filter(isValidSplitResultCompetitor);
}

export function isVisibleSplitResultCompetitor(
  competitor: CompetitorResultLike
) {
  return !['Active', 'Inactive', 'Finished'].includes(competitor.status);
}

export function getLegTime(
  splits: readonly { time: number | null }[],
  index: number
) {
  const currentTime = splits[index]?.time ?? null;
  const previousTime = index === 0 ? 0 : (splits[index - 1]?.time ?? null);
  return currentTime === null || previousTime === null
    ? null
    : currentTime - previousTime;
}
