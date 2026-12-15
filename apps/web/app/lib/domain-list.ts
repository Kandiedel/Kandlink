// Links to the admins' list of blocked domains; used on the server and in the browser.

/** The list with a search and a page; the first page without a search is `/admin/domains`. */
export function domainsHref({ search, page = 1 }: { search?: string | null; page?: number }) {
  const query = new URLSearchParams();
  if (search !== undefined && search !== null && search !== '') {
    query.set('q', search);
  }
  if (page > 1) {
    query.set('page', String(page));
  }
  const text = query.toString();
  return text === '' ? '/admin/domains' : `/admin/domains?${text}`;
}
