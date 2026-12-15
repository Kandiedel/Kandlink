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
    /** The app's form for a new link; the start page sends the long URL there as `url`. */
    readonly newLink: string;
  };
  /** Facts the start page shows; all of them come from the configuration. */
  readonly product: {
    /** Origin and host of the short links, e.g. `https://ex.ample` and `ex.ample`. */
    readonly shortLinkOrigin: string;
    readonly shortLinkHost: string;
    readonly apiOrigin: string;
    /** First part of every API key, e.g. `kl`. */
    readonly apiKeyPrefix: string;
    /** Longest target URL a link accepts. */
    readonly targetUrlMaxLength: number;
    /** Days of raw clicks before they become daily totals. */
    readonly clickRetentionDays: number;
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
