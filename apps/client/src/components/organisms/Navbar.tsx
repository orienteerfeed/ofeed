import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { useSignOut } from '@/hooks/useSignOut';
import { PATHNAMES } from '@/lib/paths/pathnames';
import { useIsAuthenticated, useUser } from '@/stores/auth/auth-store';
import { Link } from '@tanstack/react-router';
import { TFunction } from 'i18next';
import { ArrowUpRight, Bug, LogOut, Menu, Shield, User } from 'lucide-react';
import { useState } from 'react';
import { NavLink } from '../../templates/MainPageLayout';
import { BrandLogo } from '../atoms';
import {
  CartButton,
  EventSearchDialog,
  LanguageSelector,
  NotificationBell,
  ThemeToggleButton,
  UserMenu,
} from '../molecules';
import { ReportTrigger } from '../molecules/ReportTrigger';

interface NavbarProps {
  navLinks: NavLink[];
  t: TFunction;
}

export function getInitials(
  ...parts: Array<string | undefined | null>
): string {
  return parts
    .flatMap(p => (p ?? '').trim().split(/\s+/))
    .filter(Boolean)
    .map(s => s[0] as string)
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

const accountActionClass =
  'flex min-h-11 w-full items-center gap-3 rounded-sm text-base font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

const navItemClass =
  'inline-flex h-10 items-center gap-1 text-sm font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm';

/**
 * Global header. Desktop: logo, main navigation, search field, actions and
 * account. Mobile: compact top bar (logo, search, notifications, menu); the
 * section navigation lives in `BottomNav`.
 */
export function Navbar({ navLinks, t }: NavbarProps) {
  const [isOpen, setIsOpen] = useState(false);
  const isLoggedIn = useIsAuthenticated();
  const user = useUser();
  const signOut = useSignOut();

  const userWithInitials = user
    ? { ...user, initials: getInitials(user.firstname, user.lastname) }
    : undefined;

  return (
    <header
      data-navbar
      className="no-print sticky top-0 z-50 border-b border-line bg-background/95 backdrop-blur-sm safe-area-top"
    >
      <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-4 px-4 md:h-16 md:gap-8 md:px-8 lg:px-12">
        <Link
          to="/"
          aria-label={t('Organisms.Navbar.Home')}
          className="flex shrink-0 items-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <BrandLogo size="md" className="max-md:[&_span:last-child]:text-lg" />
        </Link>

        <nav
          aria-label={t('Organisms.Navbar.MainNavigation')}
          className="hidden items-center gap-6 lg:flex"
        >
          {navLinks.map(link =>
            link.external ? (
              <a
                key={link.path}
                href={link.path}
                target="_blank"
                rel="noopener noreferrer"
                className={navItemClass}
              >
                {link.label}
                <ArrowUpRight aria-hidden className="size-3.5" />
              </a>
            ) : (
              <Link
                key={link.path}
                to={link.path}
                activeOptions={{ exact: link.path === '/' }}
                className={navItemClass}
                activeProps={{ className: 'text-ink font-semibold' }}
              >
                {link.label}
              </Link>
            )
          )}
        </nav>

        <div className="ml-auto flex min-w-0 items-center gap-1 md:gap-2">
          <div className="hidden w-64 md:block xl:w-80">
            <EventSearchDialog trigger="field" />
          </div>
          <div className="md:hidden">
            <EventSearchDialog />
          </div>
          <div className="hidden items-center gap-1 md:flex">
            <LanguageSelector />
            <ThemeToggleButton />
          </div>
          {isLoggedIn && <NotificationBell />}
          <CartButton />

          <div className="hidden md:block">
            {isLoggedIn && userWithInitials ? (
              <UserMenu user={userWithInitials} t={t} />
            ) : (
              <Button variant="outline" size="sm" className="h-9" asChild>
                <Link to="/auth/signin">
                  <User aria-hidden />
                  {t('Organisms.Navbar.SignIn')}
                </Link>
              </Button>
            )}
          </div>

          <Sheet open={isOpen} onOpenChange={setIsOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden"
                aria-label={t('Organisms.Navbar.Menu')}
              >
                <Menu className="size-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-72 bg-background">
              <SheetTitle className="sr-only">
                {t('Organisms.Navbar.Menu')}
              </SheetTitle>
              <SheetDescription className="sr-only">
                {t('Organisms.Navbar.MenuDescription')}
              </SheetDescription>
              <div className="-mx-1 flex h-full flex-col gap-6 overflow-y-auto px-1 pt-2">
                <BrandLogo size="sm" />
                <nav
                  aria-label={t('Organisms.Navbar.MainNavigation')}
                  className="flex flex-col"
                >
                  {navLinks.map(link =>
                    link.external ? (
                      <a
                        key={link.path}
                        href={link.path}
                        className="flex items-center justify-between border-b border-line py-3 text-base font-semibold text-ink"
                        onClick={() => setIsOpen(false)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {link.label}
                        <ArrowUpRight
                          aria-hidden
                          className="size-4 text-ink-muted"
                        />
                      </a>
                    ) : (
                      <Link
                        key={link.path}
                        to={link.path}
                        activeOptions={{ exact: link.path === '/' }}
                        className="flex items-center justify-between border-b border-line py-3 text-base font-semibold text-ink-muted"
                        activeProps={{ className: 'text-ink' }}
                        onClick={() => setIsOpen(false)}
                      >
                        {link.label}
                      </Link>
                    )
                  )}
                  {isLoggedIn ? (
                    <Link
                      to="/organizer"
                      className="flex items-center justify-between border-b border-line py-3 text-base font-semibold text-ink-muted"
                      activeProps={{ className: 'text-ink' }}
                      onClick={() => setIsOpen(false)}
                    >
                      {t('Organisms.Navbar.Organizer')}
                    </Link>
                  ) : null}
                </nav>
                <div className="flex items-center gap-1">
                  <LanguageSelector />
                  <ThemeToggleButton />
                </div>
                <div className="mt-auto border-t border-line pt-4">
                  {isLoggedIn && userWithInitials ? (
                    <>
                      <Link
                        to="/profile"
                        onClick={() => setIsOpen(false)}
                        className="flex items-center gap-3"
                      >
                        <span className="flex size-10 items-center justify-center rounded-full bg-ink text-sm font-bold text-background">
                          {userWithInitials.initials}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">
                            {userWithInitials.firstname}{' '}
                            {userWithInitials.lastname}
                          </span>
                          <span className="block truncate text-xs text-ink-muted">
                            {userWithInitials.organisation ??
                              userWithInitials.club}
                          </span>
                        </span>
                      </Link>
                      <div className="mt-3 flex flex-col">
                        {userWithInitials.role === 'ADMIN' && (
                          <Link
                            {...PATHNAMES.adminDashboard()}
                            onClick={() => setIsOpen(false)}
                            className={`${accountActionClass} text-ink`}
                          >
                            <Shield aria-hidden className="size-4" />
                            {t('Organisms.Navbar.AdminZone')}
                          </Link>
                        )}
                        <ReportTrigger
                          onOpen={() => setIsOpen(false)}
                          className={`${accountActionClass} text-ink`}
                        >
                          <Bug aria-hidden className="size-4" />
                          {t('Organisms.Navbar.ReportIssue')}
                        </ReportTrigger>
                        <button
                          type="button"
                          onClick={() => {
                            setIsOpen(false);
                            signOut();
                          }}
                          className={`${accountActionClass} cursor-pointer text-destructive`}
                        >
                          <LogOut aria-hidden className="size-4" />
                          {t('Organisms.Navbar.LogOut')}
                        </button>
                      </div>
                    </>
                  ) : (
                    <Button className="w-full" asChild>
                      <Link to="/auth/signin" onClick={() => setIsOpen(false)}>
                        <User aria-hidden />
                        {t('Organisms.Navbar.SignIn')}
                      </Link>
                    </Button>
                  )}
                </div>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
