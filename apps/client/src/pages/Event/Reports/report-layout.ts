/**
 * Automatic breaks of the report sheet: a group that would be cut by the end
 * of a column moves to the next column when it fits there whole and the column
 * is already well filled; otherwise it flows on, which saves paper.
 */

/** Share of a column that must be used before a group may leave the rest of it empty. */
export const SMART_BREAK_MIN_FILL = 0.5;

/** Page margin of the printed sheet (`@page`), in mm. */
export const PAGE_MARGIN_MM = 12;
/** Gap between the columns, in mm (`report-sheet.css`). */
export const COLUMN_GAP_MM = 8;

const MM = 96 / 25.4;

export interface SmartBreakPlan {
  /** Height of every group, in px, with the space after it. */
  heights: readonly number[];
  columns: number;
  /** Height of a column on the first page, below the header of the sheet. */
  firstHeight: number;
  /** Height of a column on the other pages. */
  pageHeight: number;
  minFill?: number;
}

/**
 * Which groups must not be cut (`true`): the ones that fit a column whole but
 * not what is left of the current one, and the current one is filled at least
 * `minFill`. The rest flows like text; a group taller than a column always does.
 */
export function planSmartBreaks({
  heights,
  columns,
  firstHeight,
  pageHeight,
  minFill = SMART_BREAK_MIN_FILL,
}: SmartBreakPlan): boolean[] {
  const capacity = (column: number) =>
    Math.floor(column / columns) === 0 ? firstHeight : pageHeight;
  let column = 0;
  let used = 0;
  return heights.map(height => {
    const left = capacity(column) - used;
    if (height <= left) {
      used += height;
      return false;
    }
    if (height <= capacity(column + 1) && used >= minFill * capacity(column)) {
      column += 1;
      used = height;
      return true;
    }
    // Flows through the columns; what is left over starts the next one.
    let rest = height - left;
    column += 1;
    while (rest > capacity(column)) {
      rest -= capacity(column);
      column += 1;
    }
    used = rest;
    return false;
  });
}

/** Heights of the groups of a sheet laid out at the width of the printed column. */
export function measureSheet(
  article: HTMLElement,
  columns: number,
  landscape: boolean
): Omit<SmartBreakPlan, 'minFill'> | null {
  const flow = article.querySelector<HTMLElement>('.report-sheet__flow');
  const header = article.querySelector<HTMLElement>('.report-sheet__header');
  if (!flow || !header) return null;
  const groups = Array.from(
    flow.querySelectorAll<HTMLElement>(':scope > .report-sheet__group')
  );
  const paperWidth = landscape ? 297 : 210;
  const paperHeight = landscape ? 210 : 297;
  const contentWidth = paperWidth - 2 * PAGE_MARGIN_MM;
  const columnWidth = (contentWidth - COLUMN_GAP_MM * (columns - 1)) / columns;

  // One column of the print width, laid out here and put back at once.
  const saved = flow.style.cssText;
  flow.style.columnCount = '1';
  flow.style.width = `${columnWidth}mm`;
  for (const group of groups) group.style.contentVisibility = 'visible';
  const space = (element: HTMLElement) =>
    Number.parseFloat(getComputedStyle(element).marginBottom) || 0;
  const heights = groups.map(
    group => group.getBoundingClientRect().height + space(group)
  );
  const headerHeight = header.getBoundingClientRect().height + space(header);
  for (const group of groups) group.style.removeProperty('content-visibility');
  flow.style.cssText = saved;

  const pageHeight = (paperHeight - 2 * PAGE_MARGIN_MM) * MM;
  return {
    heights,
    columns,
    firstHeight: pageHeight - headerHeight,
    pageHeight,
  };
}
