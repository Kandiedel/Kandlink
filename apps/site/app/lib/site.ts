import { useRouteLoaderData } from 'react-router';

import type { loader } from '../root.tsx';

/** What the pages need from the configuration, as the root loader hands it to the browser. */
export interface SiteData {
  readonly brandName: string;
  readonly parentName: string;
  readonly parentUrl: string;
  /** The website's own origin, for canonical and social links. */
  readonly origin: string;
  /** Pages of the web app the website links to. */
  readonly links: {
    readonly signIn: string;
    readonly signUp: string;
  };
}

/** The site data of the root loader; pages render only after it ran. */
export function useSite(): SiteData {
  const data = useRouteLoaderData<typeof loader>('root');
  if (data === undefined) {
    throw new Error('useSite() needs the data of the root loader');
  }
  return data.site;
}
