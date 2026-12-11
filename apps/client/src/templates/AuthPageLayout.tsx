import { Link } from '@tanstack/react-router';
import { TFunction } from 'i18next';
import { ArrowLeft } from 'lucide-react';
import { BrandLogo, GeneratedCover } from '../components/atoms';
import { LanguageSelector, ThemeToggleButton } from '../components/molecules';

interface AuthPageLayoutProps {
  children: React.ReactNode;
  t: TFunction;
  pageName?: string;
}

/**
 * Auth shell (sign-in, registration, password reset, e-mail verification).
 * Desktop: form on the left, dark contour brand panel with the claim on the
 * right. Mobile: compact top bar and a contour band above the form.
 */
export const AuthPageLayout: React.FC<AuthPageLayoutProps> = ({
  children,
  t,
}) => {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="flex h-14 items-center gap-3 border-b border-line px-4 md:h-16 md:px-8">
        <Link
          to="/"
          aria-label={t('Organisms.Navbar.Home')}
          className="rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <BrandLogo size="md" />
        </Link>
        <Link
          to="/"
          className="group ml-auto hidden items-center text-sm font-medium text-ink-muted transition-colors hover:text-ink sm:flex"
        >
          <ArrowLeft
            aria-hidden
            className="mr-1.5 size-4 transition-transform group-hover:-translate-x-0.5"
          />
          {t('Back', { ns: 'common' })}
        </Link>
        <div className="ml-auto flex items-center gap-1 sm:ml-2">
          <LanguageSelector />
          <ThemeToggleButton />
        </div>
      </header>

      <div className="flex flex-1">
        <main className="flex flex-1 flex-col">
          <div className="h-[88px] shrink-0 lg:hidden">
            <GeneratedCover eventId="auth-zimni-liga-brno" />
          </div>
          <div className="flex flex-1 items-start justify-center px-5 py-8 md:items-center md:px-8">
            <div className="w-full max-w-[400px]">{children}</div>
          </div>
        </main>

        <aside
          aria-label={t('Templates.Auth.BrandPanelLabel')}
          className="dark relative hidden w-[min(44vw,640px)] shrink-0 overflow-hidden bg-background text-foreground lg:flex lg:flex-col lg:justify-end"
        >
          <div className="absolute inset-0">
            <GeneratedCover eventId="auth-lyzarsky-ob-jizerky" />
          </div>
          <div className="relative flex flex-col gap-4 p-14">
            <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-background/80 px-3 py-1.5 text-[13px] font-semibold">
              <span aria-hidden className="size-2 rounded-full bg-signal" />
              {t('Templates.Auth.BrandPanelLabel')}
            </span>
            <p className="max-w-[520px] text-[44px] font-bold leading-[1.05] tracking-[-0.03em]">
              {t('Pages.Home.Hero.Claim')}
            </p>
            <p className="max-w-[440px] text-base leading-relaxed text-ink-muted">
              {t('Pages.Home.Hero.Subtitle')}
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
};
