import type { Prisma } from '../../generated/prisma/client.js';

/** Columns of a course control an organizer does not edit, kept when its place stays. */
export const sequenceSelect = {
  controlId: true,
  controlCode: true,
  type: true,
  mapText: true,
  mapTextX: true,
  mapTextY: true,
  mapTextUnit: true,
  legLength: true,
  score: true,
  randomOrder: true,
  specialInstruction: true,
  tapedRouteLength: true,
} as const satisfies Prisma.CourseControlSelect;

export type SequenceRow = Prisma.CourseControlGetPayload<{ select: typeof sequenceSelect }>;
type Point = Pick<SequenceRow, 'controlId' | 'controlCode' | 'type'>;

const isControl = (row: Pick<SequenceRow, 'type'>) => !row.type || row.type === 'CONTROL';

export function controlCodesOf(
  rows: ReadonlyArray<Pick<SequenceRow, 'controlCode' | 'type'>>,
): string[] {
  return rows.filter(isControl).map((row) => row.controlCode);
}

const blank = (point: Point, randomOrder: boolean): SequenceRow => ({
  ...point,
  mapText: null,
  mapTextX: null,
  mapTextY: null,
  mapTextUnit: null,
  legLength: null,
  score: null,
  randomOrder,
  specialInstruction: 'NONE',
  tapedRouteLength: null,
});

/**
 * Course with a new order of controls. The start, the finish and the data of
 * controls that stay are kept; crossing points follow the control they followed.
 * A leg length is kept only when the leg still joins the same two points.
 */
export function rebuildSequence(
  rows: readonly SequenceRow[],
  controls: ReadonlyArray<{ id: number; code: string }>,
): SequenceRow[] {
  const lead: SequenceRow[] = [];
  const finish: SequenceRow[] = [];
  const stays: Array<{ row: SequenceRow; followers: SequenceRow[]; used: boolean }> = [];
  for (const row of rows) {
    if (isControl(row)) stays.push({ row, followers: [], used: false });
    else if (row.type === 'FINISH') finish.push(row);
    else (stays.at(-1)?.followers ?? lead).push(row);
  }
  const randomOrder = stays.length > 0 && stays.every(({ row }) => row.randomOrder);

  const result = [...lead];
  for (const control of controls) {
    const kept = stays.find((item) => !item.used && item.row.controlCode === control.code);
    if (kept) kept.used = true;
    result.push(
      kept
        ? { ...kept.row, controlId: control.id }
        : blank({ controlId: control.id, controlCode: control.code, type: 'CONTROL' }, randomOrder),
      ...(kept?.followers ?? []),
    );
  }
  result.push(...finish);

  const legs = new Set(
    rows.slice(1).map((row, index) => `${rows[index]!.controlCode}>${row.controlCode}`),
  );
  return result.map((row, index) => {
    const previous = result[index - 1];
    return row.legLength === null ||
      !previous ||
      legs.has(`${previous.controlCode}>${row.controlCode}`)
      ? row
      : { ...row, legLength: null };
  });
}

/** Course without stored controls: from the only start to the only finish of the event. */
export function newSequence(
  terminals: ReadonlyArray<{ id: number; code: string; type: string }>,
): SequenceRow[] {
  return (['START', 'FINISH'] as const).flatMap((type) => {
    const [only, ...others] = terminals.filter((control) => control.type === type);
    return only && others.length === 0
      ? [blank({ controlId: only.id, controlCode: only.code, type }, false)]
      : [];
  });
}
