import { z } from 'zod';

/** Limits shared by the client form and the server endpoint. */
export const FEEDBACK_LIMITS = {
  titleMin: 3,
  titleMax: 120,
  messageMin: 10,
  messageMax: 4000,
  emailMax: 254,
  maxFiles: 5,
  maxFileBytes: 8 * 1024 * 1024,
  // Discord rejects a request above 25 MiB; leave headroom for the fields.
  maxTotalBytes: 20 * 1024 * 1024,
  filenameMax: 100,
} as const;

export const FEEDBACK_TYPES = ['bug', 'feature', 'contact'] as const;
export const feedbackTypeSchema = z.enum(FEEDBACK_TYPES);
export type FeedbackType = z.infer<typeof feedbackTypeSchema>;

/** Detected content types accepted as attachments (validated by magic bytes on the server). */
export const FEEDBACK_ATTACHMENT_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
] as const;
export type FeedbackAttachmentType = (typeof FEEDBACK_ATTACHMENT_TYPES)[number];

// Static screen labels only: never accept a visited pathname or URL.
export const FEEDBACK_SCREENS = [
  'home', 'events', 'auth', 'account', 'organizer', 'admin',
  'checkout', 'about', 'roadmap', 'report', 'other',
] as const;
export const feedbackScreenSchema = z.enum(FEEDBACK_SCREENS);
export type FeedbackScreen = z.infer<typeof feedbackScreenSchema>;

/** Opt-in technical data. Never tokens, cookies, storage, user id or payloads. */
export const feedbackTechnicalDataSchema = z.object({
  appVersion: z.string().trim().max(40).optional(),
  route: feedbackScreenSchema.optional(),
  userAgent: z.string().trim().max(300).optional(),
  locale: z.string().trim().max(20).optional(),
  viewport: z
    .object({
      width: z.number().int().min(0).max(20000),
      height: z.number().int().min(0).max(20000),
    })
    .optional(),
  theme: z.enum(['light', 'dark', 'system']).optional(),
});
export type FeedbackTechnicalData = z.infer<typeof feedbackTechnicalDataSchema>;

export const feedbackSubmissionSchema = z.object({
  type: feedbackTypeSchema,
  title: z.string().trim().min(FEEDBACK_LIMITS.titleMin).max(FEEDBACK_LIMITS.titleMax),
  message: z.string().trim().min(FEEDBACK_LIMITS.messageMin).max(FEEDBACK_LIMITS.messageMax),
  email: z.string().trim().max(FEEDBACK_LIMITS.emailMax).email(),
  consent: z.literal(true),
  technicalData: feedbackTechnicalDataSchema.optional(),
});
export type FeedbackSubmission = z.infer<typeof feedbackSubmissionSchema>;

/** Roadmap, as mapped from GitHub milestones. */
export const roadmapMilestoneSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  description: z.string().nullable(),
  state: z.enum(['open', 'closed']),
  dueOn: z.string().datetime().nullable(),
  closedAt: z.string().datetime().nullable(),
  openIssues: z.number().int().min(0),
  closedIssues: z.number().int().min(0),
  url: z.string().url(),
});
export type RoadmapMilestone = z.infer<typeof roadmapMilestoneSchema>;

export const roadmapResponseSchema = z.object({
  milestones: z.array(roadmapMilestoneSchema),
  fetchedAt: z.string().datetime(),
  stale: z.boolean(),
});
export type RoadmapResponse = z.infer<typeof roadmapResponseSchema>;

export type RoadmapColumns = {
  now: RoadmapMilestone[];
  next: RoadmapMilestone[];
  done: RoadmapMilestone[];
};

export const ROADMAP_DONE_WINDOW_DAYS = 90;

/** Share of closed issues, 0..1. A milestone without issues has no progress. */
export function milestoneProgress(
  milestone: Pick<RoadmapMilestone, 'openIssues' | 'closedIssues'>
): number {
  const total = milestone.openIssues + milestone.closedIssues;
  return total === 0 ? 0 : milestone.closedIssues / total;
}

/**
 * Right now = open with a due date (nearest first); Up next = open without a
 * due date; Recently done = closed within the last 90 days (newest first).
 */
export function groupRoadmap(
  milestones: readonly RoadmapMilestone[],
  now: Date = new Date()
): RoadmapColumns {
  const cutoff = now.getTime() - ROADMAP_DONE_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const byDue = (a: RoadmapMilestone, b: RoadmapMilestone) =>
    Date.parse(a.dueOn ?? '') - Date.parse(b.dueOn ?? '');
  const byClosedDesc = (a: RoadmapMilestone, b: RoadmapMilestone) =>
    Date.parse(b.closedAt ?? '') - Date.parse(a.closedAt ?? '');
  return {
    now: milestones.filter(m => m.state === 'open' && m.dueOn !== null).sort(byDue),
    next: milestones.filter(m => m.state === 'open' && m.dueOn === null),
    done: milestones
      .filter(m => m.state === 'closed' && m.closedAt !== null && Date.parse(m.closedAt) >= cutoff)
      .sort(byClosedDesc),
  };
}
