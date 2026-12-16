import { createFileRoute, notFound, redirect } from '@tanstack/react-router';

/**
 * Management pages used to sit directly under `/events/$eventId`. Old links
 * (bookmarks, e-mails, notifications) keep working: the path, query and hash
 * move under `/manage`. Anything else below the event is not found.
 */
const LEGACY_MANAGE_PAGES = new Set([
  'settings',
  'start-list',
  'office',
  'readout',
  'reports',
  'report',
  'insights',
]);

export const Route = createFileRoute('/events/$eventId/$')({
  beforeLoad: ({ location, params }) => {
    const rest = params._splat ?? '';
    if (!LEGACY_MANAGE_PAGES.has(rest.split('/')[0] ?? '')) {
      throw notFound();
    }
    const hash = location.hash ? `#${location.hash.replace(/^#/, '')}` : '';
    throw redirect({
      href: `/events/${encodeURIComponent(params.eventId)}/manage/${rest}${location.searchStr}${hash}`,
      replace: true,
    });
  },
});
