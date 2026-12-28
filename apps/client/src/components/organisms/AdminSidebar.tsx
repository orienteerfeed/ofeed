import { BrandSymbol } from '@/components/atoms';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from '@/components/ui/sidebar';
import { useUser } from '@/stores/auth';
import { Link, useLocation } from '@tanstack/react-router';
import {
  CalendarDays,
  ExternalLink,
  IdCard,
  LayoutDashboard,
  Medal,
  Megaphone,
  Bot,
  Users,
  Radio,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { PATHNAMES } from '@/lib/paths/pathnames';

type AdminNavItemKey =
  | 'dashboard'
  | 'users'
  | 'events'
  | 'systemMessages'
  | 'ranking'
  | 'registrations'
  | 'devices'
  | 'mcp';
// System inventory is independent from event-owned devices.

type AdminSidebarProps = {
  activeItem: AdminNavItemKey;
};

function getInitials(...parts: Array<string | null | undefined>) {
  return parts
    .flatMap(part => (part ?? '').trim().split(/\s+/))
    .filter(Boolean)
    .map(part => part[0] as string)
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

export function AdminSidebar({ activeItem }: AdminSidebarProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const user = useUser();

  const navigationItems = [
    {
      key: 'dashboard' as const,
      to: PATHNAMES.adminDashboard().to,
      label: t('Pages.Admin.Navigation.Dashboard'),
      icon: LayoutDashboard,
      active: activeItem === 'dashboard',
    },
    {
      key: 'users' as const,
      to: PATHNAMES.adminUsers().to,
      label: t('Pages.Admin.Navigation.Users'),
      icon: Users,
      active: activeItem === 'users',
    },
    {
      key: 'events' as const,
      to: PATHNAMES.adminEvents().to,
      label: t('Pages.Admin.Navigation.Events'),
      icon: CalendarDays,
      active: activeItem === 'events',
    },
    {
      key: 'devices' as const,
      to: PATHNAMES.adminDevices().to,
      label: t('Pages.Admin.SystemDevices.Title'),
      icon: Radio,
      active: activeItem === 'devices',
    },
    {
      key: 'systemMessages' as const,
      to: PATHNAMES.adminSystemMessages().to,
      label: t('Pages.Admin.Navigation.SystemMessages'),
      icon: Megaphone,
      active: activeItem === 'systemMessages',
    },
    {
      key: 'mcp' as const,
      to: PATHNAMES.adminMcp().to,
      label: t('Connector.Admin.Nav'),
      icon: Bot,
      active: activeItem === 'mcp',
    },
    {
      key: 'ranking' as const,
      to: PATHNAMES.adminCzechRanking().to,
      label: t('Pages.Admin.Navigation.CzechRanking'),
      icon: Medal,
      active: activeItem === 'ranking',
    },
    {
      key: 'registrations' as const,
      to: PATHNAMES.adminRegistrations().to,
      label: t('Pages.Admin.Navigation.Registrations'),
      icon: IdCard,
      active: activeItem === 'registrations',
    },
  ];

  const userInitials = getInitials(user?.firstname, user?.lastname);
  const userName = [user?.firstname, user?.lastname].filter(Boolean).join(' ');

  return (
    <Sidebar
      variant="inset"
      collapsible="icon"
      className="border-r border-line p-0 [&_[data-sidebar=sidebar]]:bg-background"
    >
      <SidebarHeader className="p-3">
        <Link
          to={PATHNAMES.adminDashboard().to}
          className="flex items-center gap-3 rounded-md px-2 py-2 transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-ring group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:size-9 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
        >
          <BrandSymbol className="size-6 shrink-0 text-ink" />
          <div className="grid flex-1 text-left leading-tight group-data-[collapsible=icon]:hidden">
            <span className="truncate text-base font-bold tracking-tight text-ink">
              OFeed
            </span>
            <span className="truncate text-xs text-ink-muted">
              {t('Pages.Admin.Common.Zone')}
            </span>
          </div>
        </Link>
      </SidebarHeader>

      <SidebarContent className="gap-0">
        <SidebarGroup className="px-3 py-2">
          <SidebarGroupLabel className="text-xs font-medium text-ink-muted">
            {t('Pages.Admin.Common.Navigation')}
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {navigationItems.map(item => {
                const Icon = item.icon;
                const isRouteActive =
                  item.to === PATHNAMES.adminDashboard().to
                    ? location.pathname === item.to ||
                      location.pathname === `${item.to}/`
                    : location.pathname.startsWith(item.to);

                return (
                  <SidebarMenuItem key={item.key}>
                    <SidebarMenuButton
                      asChild
                      isActive={item.active || isRouteActive}
                      tooltip={item.label}
                      className="h-10 rounded-md px-3 text-sm text-ink-muted hover:bg-surface hover:text-ink data-[active=true]:bg-sunk data-[active=true]:text-ink group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:!size-9"
                    >
                      <Link
                        to={item.to}
                        aria-current={
                          item.active || isRouteActive ? 'page' : undefined
                        }
                      >
                        <Icon aria-hidden="true" />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="gap-2 border-t border-line p-3">
        <div className="flex items-center gap-3 rounded-xl border border-line bg-raised px-2.5 py-2.5 group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:size-9 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0">
          <Avatar className="h-8 w-8 shrink-0 rounded-full">
            <AvatarFallback className="rounded-full bg-ink text-xs font-semibold text-background">
              {userInitials || 'AD'}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
            <div className="truncate text-sm font-medium text-ink">
              {userName}
            </div>
            <div className="truncate text-xs uppercase tracking-wide text-ink-muted">
              {user?.role ?? 'ADMIN'}
            </div>
          </div>
        </div>

        <Button
          variant="outline"
          asChild
          className="h-10 justify-start px-3 group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:size-9 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0"
        >
          <Link to={PATHNAMES.home().to}>
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            <span className="group-data-[collapsible=icon]:hidden">
              {t('Pages.Admin.Navigation.BackToSite')}
            </span>
          </Link>
        </Button>
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  );
}
