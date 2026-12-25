import type { ParseKeys } from 'i18next';
import {
  ChartLine,
  ChartNoAxesCombined,
  ClipboardList,
  FileText,
  Flag,
  LayoutDashboard,
  ListOrdered,
  Printer,
  Radio,
  ScanLine,
  ScanSearch,
  Settings,
  TriangleAlert,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

import type { EventUiPermission } from '@/lib/event-access';
import PATHNAMES from '@/lib/paths/pathnames';

export type EventManageSection =
  | 'overview'
  | 'entries'
  | 'startLists'
  | 'readout'
  | 'results'
  | 'insights'
  | 'office'
  | 'devices'
  | 'payments'
  | 'anomalies'
  | 'cards'
  | 'entryTimeline'
  | 'reports'
  | 'changes'
  | 'settings';

export interface EventManageNavItem {
  section: EventManageSection;
  icon: LucideIcon;
  labelKey: ParseKeys;
  target: { to: string; params: { eventId: string } };
  search?: Record<string, string>;
  /** Shown when the user has the permission, or one of them. */
  permission?: EventUiPermission | readonly EventUiPermission[];
  /** The route admits only the event author and administrators. */
  ownerOnly?: boolean;
  /** Page of the section above it. */
  nested?: boolean;
}

function navItems(eventId: string): EventManageNavItem[] {
  return [
    {
      section: 'overview',
      icon: LayoutDashboard,
      labelKey: 'Pages.Manage.Overview.Title',
      target: PATHNAMES.eventManage(eventId),
      permission: 'event.read',
    },
    {
      section: 'entries',
      icon: ClipboardList,
      labelKey: 'Pages.Manage.Entries',
      target: PATHNAMES.eventEntries(eventId),
      ownerOnly: true,
    },
    {
      section: 'startLists',
      icon: ListOrdered,
      labelKey: 'Pages.Manage.StartLists',
      target: PATHNAMES.eventStartList(eventId),
      permission: 'startlist.read',
    },
    {
      section: 'office',
      icon: Wallet,
      labelKey: 'Pages.Manage.Office',
      target: PATHNAMES.eventOffice(eventId),
      permission: ['payments.collect', 'cashdesk.optional'],
    },
    {
      section: 'readout',
      icon: ScanLine,
      labelKey: 'Pages.Manage.Readout',
      target: PATHNAMES.eventReadout(eventId),
      permission: 'timing.readout',
    },
    {
      section: 'results',
      icon: Flag,
      labelKey: 'Pages.Manage.Results',
      target: PATHNAMES.eventDetail(eventId),
      search: { tab: 'results' },
    },
    {
      section: 'insights',
      icon: ChartNoAxesCombined,
      labelKey: 'Pages.Insights.Title',
      target: PATHNAMES.eventInsights(eventId),
      ownerOnly: true,
    },
    {
      section: 'devices',
      icon: Radio,
      labelKey: 'Pages.Manage.Devices',
      target: PATHNAMES.eventDeviceInsight(eventId),
      ownerOnly: true,
      nested: true,
    },
    {
      section: 'payments',
      icon: Wallet,
      labelKey: 'Pages.Manage.Payments',
      target: PATHNAMES.eventPaymentInsight(eventId),
      ownerOnly: true,
      nested: true,
    },
    {
      section: 'anomalies',
      icon: TriangleAlert,
      labelKey: 'Pages.Manage.Anomalies',
      target: PATHNAMES.eventAnomalyInsight(eventId),
      ownerOnly: true,
      nested: true,
    },
    {
      section: 'cards',
      icon: ScanSearch,
      labelKey: 'Pages.Insights.Cards.Title',
      target: PATHNAMES.eventCardInsight(eventId),
      ownerOnly: true,
      nested: true,
    },
    {
      section: 'entryTimeline',
      icon: ChartLine,
      labelKey: 'Pages.Insights.Entries.Title',
      target: PATHNAMES.eventEntryInsight(eventId),
      ownerOnly: true,
      nested: true,
    },
    {
      section: 'reports',
      icon: Printer,
      labelKey: 'Pages.Manage.Reports',
      target: PATHNAMES.eventReports(eventId),
      permission: 'reports.print',
    },
    {
      section: 'changes',
      icon: FileText,
      labelKey: 'Pages.Manage.Changes',
      target: PATHNAMES.eventReport(eventId),
      ownerOnly: true,
    },
    {
      section: 'settings',
      icon: Settings,
      labelKey: 'Pages.Manage.Settings',
      target: PATHNAMES.eventSettings(eventId),
      permission: 'event.read',
    },
  ];
}

export interface EventManageViewer {
  /** Event author or administrator: every section. */
  owner: boolean;
  can: (permission: EventUiPermission) => boolean;
}

/**
 * Sections of the event management the user may open. It only hides links: the
 * route guards and the server decide.
 */
export function visibleManageItems(
  eventId: string,
  { owner, can }: EventManageViewer
): EventManageNavItem[] {
  return navItems(eventId).filter(item => {
    if (owner) return true;
    if (item.ownerOnly) return false;
    return !item.permission || [item.permission].flat().some(can);
  });
}
