export const PATHNAMES = {
  home: () => ({ to: '/', params: {} as const }),
  about: () => ({ to: '/about', params: {} as const }),
  roadmap: () => ({ to: '/roadmap', params: {} as const }),
  report: () => ({ to: '/report', params: {} as const }),
  contact: () => ({ to: '/contact', params: {} as const }),
  event: () => ({ to: '/event', params: {} as const }),
  myEvents: () => ({ to: '/my-events', params: {} as const }),
  organizer: () => ({ to: '/organizer', params: {} as const }),
  organizerOrganization: (organizationId: string) => ({
    to: '/organizer/organizations/$organizationId',
    params: { organizationId } as const,
  }),
  adminDevices: () => ({ to: '/admin/devices', params: {} as const }),
  adminDashboard: () => ({ to: '/admin', params: {} as const }),
  adminUsers: () => ({ to: '/admin/users', params: {} as const }),
  adminEvents: () => ({ to: '/admin/events', params: {} as const }),
  adminSystemMessages: () => ({
    to: '/admin/system-messages',
    params: {} as const,
  }),
  adminMcp: () => ({ to: '/admin/mcp', params: {} as const }),
  connectedApplications: () => ({
    to: '/profile',
    params: {} as const,
    url: '/profile?tab=assistants',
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
  eventRaceReport: (eventId: string, competitorId: number) => ({
    to: '/events/$eventId/performance-report/$competitorId',
    params: { eventId, competitorId: String(competitorId) } as const,
    url: `/events/${eventId}/performance-report/${competitorId}`,
  }),
  eventReport: (eventId: string) => ({
    to: '/events/$eventId/manage/report',
    params: { eventId } as const,
    url: `/events/${eventId}/manage/report`,
  }),
  eventInsights: (eventId: string) => ({
    to: '/events/$eventId/manage/insights',
    params: { eventId } as const,
    url: `/events/${eventId}/manage/insights`,
  }),
  eventAnomalyInsight: (eventId: string) => ({
    to: '/events/$eventId/manage/insights/anomalies',
    params: { eventId } as const,
  }),
  eventRadioPunches: (eventId: string) => ({
    to: '/events/$eventId/manage/insights/punches',
    params: { eventId } as const,
  }),
  eventCardInsight: (eventId: string) => ({
    to: '/events/$eventId/manage/insights/cards',
    params: { eventId } as const,
  }),
  eventEntryInsight: (eventId: string) => ({
    to: '/events/$eventId/manage/insights/entries',
    params: { eventId } as const,
  }),
  eventPaymentInsight: (eventId: string) => ({
    to: '/events/$eventId/manage/insights/payments',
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
  eventManage: (eventId: string) => ({
    to: '/events/$eventId/manage',
    params: { eventId } as const,
    url: `/events/${eventId}/manage`,
  }),
  eventSetup: (eventId: string) => ({
    to: '/events/$eventId/manage/setup',
    params: { eventId } as const,
    url: `/events/${eventId}/manage/setup`,
  }),
  eventOffice: (eventId: string) => ({
    to: '/events/$eventId/manage/office',
    params: { eventId } as const,
    url: `/events/${eventId}/manage/office`,
  }),
  eventReadout: (eventId: string) => ({
    to: '/events/$eventId/manage/readout',
    params: { eventId } as const,
    url: `/events/${eventId}/manage/readout`,
  }),
  eventReports: (eventId: string) => ({
    to: '/events/$eventId/manage/reports',
    params: { eventId } as const,
    url: `/events/${eventId}/manage/reports`,
  }),
  eventStartList: (eventId: string) => ({
    to: '/events/$eventId/manage/start-list',
    params: { eventId } as const,
    url: `/events/${eventId}/manage/start-list`,
  }),
  eventDeviceInsight: (eventId: string) => ({
    to: '/events/$eventId/manage/insights/devices',
    params: { eventId } as const,
  }),
  eventSettings: (eventId: string) => ({
    to: '/events/$eventId/manage/settings',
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
