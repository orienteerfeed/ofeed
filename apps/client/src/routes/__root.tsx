import { ReportDialogHost } from '@/components/organisms/ReportDialogHost';
import { AppProviders } from '@/providers';
import { createRootRoute, Outlet } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { NotAuthorizedPage, NotFoundPage } from '../pages';
import { ForbiddenError, type ForbiddenArea } from '../lib/guards';

function errorStatus(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null && 'status' in error
    ? (error as { status?: number }).status
    : undefined;
}

function forbiddenArea(error: unknown): ForbiddenArea {
  return error instanceof ForbiddenError ? error.area : 'admin';
}

/** Generic fallback for unexpected errors (no shell: providers may be broken). */
function GenericError({ error }: { error: unknown }) {
  const { t } = useTranslation();
  return (
    <div className="p-6" role="alert">
      <h1 className="text-xl font-semibold">{t('Pages.ErrorPages.Generic')}</h1>
      <pre className="mt-2 whitespace-pre-wrap text-sm text-ink-muted">
        {String(error)}
      </pre>
    </div>
  );
}

export const Route = createRootRoute({
  component: RootComponent,
  // The root error boundary replaces RootComponent, so the 403 page gets its
  // own providers for the shell (navbar, theme, queries).
  errorComponent: ({ error }) => {
    if (error instanceof ForbiddenError || errorStatus(error) === 403) {
      return (
        <AppProviders>
          <NotAuthorizedPage area={forbiddenArea(error)} />
        </AppProviders>
      );
    }
    return <GenericError error={error} />;
  },
  notFoundComponent: () => {
    return <NotFoundPage />;
  },
});

function RootComponent() {
  return (
    <AppProviders>
      {/* Outlet renderuje aktuální stránku */}
      <Outlet />
      <ReportDialogHost />
    </AppProviders>
  );
}
