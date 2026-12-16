import { redirect } from 'react-router';

import type { Route } from './+types/link-stats';

/**
 * The statistics have moved onto the page of the link. Old links and bookmarks of
 * `/links/:id/stats?range=…` end there, with the same range.
 */
export function loader({ request, params }: Route.LoaderArgs) {
  const range = new URL(request.url).searchParams.get('range');
  const query = range === null ? '' : `?range=${encodeURIComponent(range)}`;
  return redirect(`/links/${params.id}${query}`, { status: 301 });
}
