import type { FeedbackScreen, FeedbackType } from '@repo/shared';
import { create } from 'zustand';

interface ReportDialogState {
  isOpen: boolean;
  /** Static screen label the report was opened from. */
  route: FeedbackScreen;
  type: FeedbackType;
  /** True while a ReportDialogHost is mounted; triggers fall back to /report. */
  hostMounted: boolean;
  open: (options: { route: FeedbackScreen; type?: FeedbackType }) => void;
  close: () => void;
  setHostMounted: (mounted: boolean) => void;
}

export const useReportDialogStore = create<ReportDialogState>(set => ({
  isOpen: false,
  route: 'other',
  type: 'bug',
  hostMounted: false,
  open: ({ route, type = 'bug' }) => set({ isOpen: true, route, type }),
  close: () => set({ isOpen: false }),
  setHostMounted: hostMounted => set({ hostMounted }),
}));
