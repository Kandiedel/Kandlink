/** The list options of the dashboard as they appear in its URL. Shared by server and browser. */
export interface LinkListParams {
  readonly search: string;
  readonly state: string;
  readonly sort: string;
}

const defaults = { state: 'all', sort: 'newest' } as const;

/**
 * The URL of the link list with these options. Defaults are left out, so the plain list is
 * just `/`; changing search, filter or sort starts again at page 1.
 */
export function linkListHref(params: LinkListParams, page = 1): string {
  const query = new URLSearchParams();
  if (params.search !== '') {
    query.set('q', params.search);
  }
  if (params.state !== defaults.state) {
    query.set('status', params.state);
  }
  if (params.sort !== defaults.sort) {
    query.set('sort', params.sort);
  }
  if (page > 1) {
    query.set('page', String(page));
  }
  const text = query.toString();
  return text === '' ? '/' : `/?${text}`;
}
