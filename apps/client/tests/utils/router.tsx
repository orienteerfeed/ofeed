import { render, type RenderResult } from '@testing-library/react';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';

/** Paths the app links to; each renders an empty page so `<Link>` resolves. */
const KNOWN_PATHS = [
  '/about',
  '/roadmap',
  '/report',
  '/auth/signin',
  '/auth/signup',
  '/auth/forgot-password',
  '/auth/reset-password/$token',
  '/my-events',
  '/notifications',
  '/profile',
  '/checkout',
  '/events/$eventId',
  '/events/$eventId/manage/settings',
  '/events/$eventId/performance-report/$competitorId',
  '/admin',
];

/**
 * Renders `ui` inside a memory router at `initialPath`. The UI is the
 * component of the route matching `initialPath`; other known routes exist so
 * links and active states resolve.
 */
export async function renderWithRouter(
  ui: ReactNode,
  { initialPath = '/' }: { initialPath?: string } = {}
): Promise<RenderResult> {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const matchPath = KNOWN_PATHS.find(p => {
    const re = new RegExp(`^${p.replace(/\$[^/]+/g, '[^/]+')}$`);
    return re.test(initialPath.split('?')[0] ?? '');
  });
  const routes = ['/', ...KNOWN_PATHS].map(path =>
    createRoute({
      getParentRoute: () => rootRoute,
      path,
      component: () =>
        path === (matchPath ?? '/') ? <>{ui}</> : <div data-route={path} />,
    })
  );
  const router = createRouter({
    routeTree: rootRoute.addChildren(routes),
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  });
  const result = render(<RouterProvider router={router} />);
  await router.load();
  return result;
}
