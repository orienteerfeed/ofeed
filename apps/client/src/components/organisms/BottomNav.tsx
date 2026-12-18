import { cn } from '@/lib/utils';
import { useIsAuthenticated } from '@/stores/auth/auth-store';
import { Link } from '@tanstack/react-router';
import {
  Bell,
  CalendarDays,
  CircleUser,
  Info,
  LogIn,
  Rows3,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface BottomNavItem {
  to:
    | '/'
    | '/my-events'
    | '/notifications'
    | '/profile'
    | '/about'
    | '/auth/signin';
  label: string;
  icon: LucideIcon;
  exact?: boolean;
}

/**
 * Mobile bottom navigation. Uses only existing routes (the rebrand does not
 * add routes): signed-in users get Events, My events, Notifications, Profile;
 * anonymous users get Events, About, Sign in.
 */
export function BottomNav({ className }: { className?: string }) {
  const { t } = useTranslation();
  const isLoggedIn = useIsAuthenticated();

  const items: BottomNavItem[] = isLoggedIn
    ? [
        {
          to: '/',
          label: t('Organisms.BottomNav.Events'),
          icon: CalendarDays,
          exact: true,
        },
        {
          to: '/my-events',
          label: t('Organisms.BottomNav.MyEvents'),
          icon: Rows3,
        },
        {
          to: '/notifications',
          label: t('Organisms.BottomNav.Notifications'),
          icon: Bell,
        },
        {
          to: '/profile',
          label: t('Organisms.BottomNav.Profile'),
          icon: CircleUser,
        },
      ]
    : [
        {
          to: '/',
          label: t('Organisms.BottomNav.Events'),
          icon: CalendarDays,
          exact: true,
        },
        { to: '/about', label: t('Organisms.BottomNav.About'), icon: Info },
        {
          to: '/auth/signin',
          label: t('Organisms.BottomNav.SignIn'),
          icon: LogIn,
        },
      ];

  return (
    <nav
      aria-label={t('Organisms.BottomNav.Label')}
      data-bottom-nav
      className={cn(
        'no-print fixed inset-x-0 bottom-0 z-40 border-t border-line bg-background/95 backdrop-blur-sm safe-area-bottom md:hidden',
        className
      )}
    >
      <ul className="mx-auto flex h-16 max-w-lg items-stretch">
        {items.map(item => {
          const Icon = item.icon;
          return (
            <li key={item.to} className="flex-1">
              <Link
                to={item.to}
                activeOptions={{ exact: item.exact ?? false }}
                className="group flex h-full flex-col items-center justify-center gap-1 text-[11px] font-semibold text-ink-muted outline-none focus-visible:text-ink"
                activeProps={{
                  className: 'text-ink font-extrabold',
                  'aria-current': 'page',
                }}
              >
                <span className="flex h-7 w-12 items-center justify-center rounded-full transition-colors group-aria-[current=page]:bg-surface">
                  <Icon aria-hidden className="size-5" />
                </span>
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
