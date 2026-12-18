import { cn } from '@/lib/utils';
import { Link, useLocation } from '@tanstack/react-router';
import { X } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { BrandLogo, Button } from '../atoms';

interface Route {
  name: string;
  path: string;
  icon?: React.ReactNode;
}

interface SidebarProps {
  routes: Route[];
  open: boolean;
  onClose: () => void;
}

interface SidebarLinksProps {
  routes: Route[];
}

export const Sidebar: React.FC<SidebarProps> = ({ routes, open, onClose }) => {
  const { t } = useTranslation();

  return (
    <div
      className={cn(
        'fixed !z-50 flex min-h-screen w-64 flex-col border-r border-line bg-background pb-10 transition-transform duration-200 ease-linear xl:!z-0',
        open ? 'translate-x-0' : '-translate-x-96'
      )}
    >
      {/* Close button */}
      <Button
        variant="ghost"
        size="icon"
        className="absolute top-4 right-4 xl:hidden"
        onClick={onClose}
        aria-label={t('Close', { ns: 'common' })}
      >
        <X className="h-5 w-5" aria-hidden="true" />
      </Button>

      {/* Brand */}
      <div className="mx-6 mt-8 flex items-center">
        <BrandLogo size="md" />
      </div>

      <div className="mt-8 mb-4 h-px bg-line" />

      {/* Navigation */}
      <nav aria-label={t('Pages.Admin.Common.Navigation')}>
        <ul className="mb-auto flex flex-col gap-1 px-4">
          <SidebarLinks routes={routes} />
        </ul>
      </nav>
    </div>
  );
};

const SidebarLinks: React.FC<SidebarLinksProps> = ({ routes }) => {
  const location = useLocation();

  const activeRoute = (routePath: string): boolean => {
    if (routePath === '/' && location.pathname === '/') {
      return true;
    }
    return location.pathname.startsWith(routePath) && routePath !== '/';
  };

  return (
    <>
      {routes.map(route => {
        const isActive = activeRoute(route.path);

        return (
          <li key={route.path}>
            <Link
              to={route.path}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'flex h-10 items-center gap-3 rounded-md px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                isActive
                  ? 'bg-sunk font-medium text-ink'
                  : 'text-ink-muted hover:bg-surface hover:text-ink'
              )}
            >
              {route.icon ? (
                <span className="flex items-center" aria-hidden="true">
                  {route.icon}
                </span>
              ) : null}
              <span>{route.name}</span>
            </Link>
          </li>
        );
      })}
    </>
  );
};
