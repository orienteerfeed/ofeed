import { z } from 'zod';

export const REPORT_KINDS = [
  'start-list',
  'results',
  'splits',
  'on-course',
  'payments',
  'cashdesk',
] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export const REPORT_GROUPINGS = ['class', 'club', 'start'] as const;
export type ReportGrouping = (typeof REPORT_GROUPINGS)[number];

/** Groupings offered for a report; the first one is the default. */
export const GROUPINGS_BY_KIND: Record<ReportKind, readonly ReportGrouping[]> =
  {
    'start-list': ['class', 'club', 'start'],
    results: ['class', 'club'],
    splits: ['class'],
    'on-course': [],
    payments: [],
    cashdesk: [],
  };

export const REPORT_BREAKS = ['none', 'auto', 'column', 'page'] as const;
/**
 * Where the next group starts: right after the previous one, where it fits
 * whole (automatic), in a new column or on a new page.
 */
export type ReportBreak = (typeof REPORT_BREAKS)[number];

export const REPORT_TIME_FORMATS = ['clock', 'relative'] as const;
/** Start time as the time of day, or relative to start 00. */
export type ReportTimeFormat = (typeof REPORT_TIME_FORMATS)[number];

/** Most columns of the sheet: in three the tables of A4 portrait no longer fit. */
export const MAX_REPORT_COLUMNS = 2;

/** Reports whose sheet can run in several columns. */
export const COLUMNS_KINDS: readonly ReportKind[] = ['start-list', 'results'];

/** Report selection kept in the URL; unknown values fall back to defaults. */
export const reportSearchSchema = z.object({
  report: z.enum(REPORT_KINDS).optional().catch(undefined),
  by: z.enum(REPORT_GROUPINGS).optional().catch(undefined),
  classId: z.coerce.number().int().positive().optional().catch(undefined),
  /** Older links: every group on a new page. */
  pages: z.boolean().optional().catch(undefined),
  /** Columns of the sheet. */
  columns: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_REPORT_COLUMNS)
    .optional()
    .catch(undefined),
  breaks: z.enum(REPORT_BREAKS).optional().catch(undefined),
  time: z.enum(REPORT_TIME_FORMATS).optional().catch(undefined),
  /** Vacant start slots in the start list. */
  vacant: z.boolean().optional().catch(undefined),
});
export type ReportSearch = z.infer<typeof reportSearchSchema>;

export interface ReportLayout {
  columns: number;
  breaks: ReportBreak;
  time: ReportTimeFormat;
  vacant: boolean;
}

/**
 * Layout of the sheet from the URL. A report that has no columns prints in one;
 * "new column" in a single column is a new page, because that is what a column
 * is there.
 */
export function reportLayout(
  kind: ReportKind,
  by: ReportGrouping,
  search: ReportSearch
): ReportLayout {
  const columns = COLUMNS_KINDS.includes(kind) ? (search.columns ?? 1) : 1;
  const wanted = search.breaks ?? (search.pages ? 'page' : 'none');
  return {
    columns,
    breaks: wanted === 'column' && columns === 1 ? 'page' : wanted,
    time: kind === 'start-list' ? (search.time ?? 'clock') : 'clock',
    // Vacant slots belong to classes, not to clubs.
    vacant: kind === 'start-list' && by !== 'club' && (search.vacant ?? false),
  };
}
