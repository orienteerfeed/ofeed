export const PATHNAMES = {
  home: () => ({ to: '/', params: {} as const }),
  about: () => ({ to: '/about', params: {} as const }),
  roadmap: () => ({ to: '/roadmap', params: {} as const }),
  report: () => ({ to: '/report', params: {} as const }),
  contact: () => ({ to: '/contact', params: {} as const }),
  event: () => ({ to: '/event', params: {} as const }),
  myEvents: () => ({ to: '/my-events', params: {} as const }),
  adminDevices: () => ({ to: '/admin/devices', params: {} as const }),
  adminDashboard: () => ({ to: '/admin', params: {} as const }),
  adminUsers: () => ({ to: '/admin/users', params: {} as const }),
  adminEvents: () => ({ to: '/admin/events', params: {} as const }),
  adminSystemMessages: () => ({
    to: '/admin/system-messages',
    params: {} as const,
  }),
  adminCzechRanking: () => ({
    to: '/admin/ranking/czech',
    params: {} as const,
  }),
  adminRegistrations: () => ({
    to: '/admin/registrations',
    params: {} as const,
  }),
  eventDetail: (eventId: string) => ({
    to: '/events/$eventId',
    params: { eventId } as const,
    url: `/e/${eventId}`,
  }),
  eventReport: (eventId: string) => ({
    to: '/events/$eventId/report',
    params: { eventId } as const,
    url: `/events/${eventId}/report`,
  }),
  eventInsights: (eventId: string) => ({
    to: '/events/$eventId/insights',
    params: { eventId } as const,
    url: `/events/${eventId}/insights`,
  }),
  eventAnomalyInsight: (eventId: string) => ({
    to: '/events/$eventId/insights/anomalies',
    params: { eventId } as const,
  }),
  eventRadioPunches: (eventId: string) => ({
    to: '/events/$eventId/insights/punches',
    params: { eventId } as const,
  }),
  eventCardInsight: (eventId: string) => ({
    to: '/events/$eventId/insights/cards',
    params: { eventId } as const,
  }),
  eventEntryInsight: (eventId: string) => ({
    to: '/events/$eventId/insights/entries',
    params: { eventId } as const,
  }),
  eventPaymentInsight: (eventId: string) => ({
    to: '/events/$eventId/insights/payments',
    params: { eventId } as const,
  }),
  eventEntries: (eventId: string) => ({
    to: '/events/$eventId/entries',
    params: { eventId } as const,
    url: `/events/${eventId}/entries`,
  }),
  eventEntryDetail: (eventId: string, entryId: string) => ({
    to: '/events/$eventId/entries/$entryId',
    params: { eventId, entryId } as const,
    url: `/events/${eventId}/entries/${entryId}`,
  }),
  eventEntryEdit: (eventId: string, entryId: string) => ({
    to: '/events/$eventId/entries/$entryId/edit',
    params: { eventId, entryId } as const,
    url: `/events/${eventId}/entries/${entryId}/edit`,
  }),
  eventSettings: (eventId: string) => ({
    to: '/events/$eventId/settings',
    params: { eventId } as const,
  }),
  classDetail: (eventId: string, classId: string) => ({
    to: '/events/$eventId/class/$classId',
    params: { eventId, classId } as const,
  }),
  checkout: () => ({ to: '/checkout', params: {} as const }),
  profile: () => ({ to: '/profile', params: {} as const }),
  blog: () => ({ to: '/blog', params: {} as const }),
  settings: () => ({ to: '/settings', params: {} as const }),
  signIn: () => ({ to: '/auth/signin', params: {} as const }),
  forgotPassword: () => ({ to: '/auth/forgot-password', params: {} as const }),
  ssoCallback: () => ({ to: '/auth/sso/callback', params: {} as const }),
  verifyEmail: (token: string) => ({
    to: '/auth/verify-email/$token',
    params: { token } as const,
  }),
  getVerifyEmail: () => ({ to: '/auth/verify-email', params: {} as const }),
  resetPassword: (token: string) => ({
    to: '/auth/reset-password/$token',
    params: { token } as const,
  }),
  getResetPassword: () => ({ to: '/auth/reset-password', params: {} as const }),
} as const;

export default PATHNAMES;
