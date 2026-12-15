import type { Locale } from '@kandlink/i18n';
import type { ComponentType } from 'react';

/** What the legal texts take from the configuration, so no domain or name is hard-coded. */
export interface LegalContext {
  readonly brandName: string;
  /** Host names of the website, the web app, the API and the short links. */
  readonly hosts: {
    readonly site: string;
    readonly app: string;
    readonly api: string;
    readonly shortLink: string;
  };
  /** The web app's form for reporting abusive links. */
  readonly reportAbuseUrl: string;
}

/** One legal text in every language: a missing translation is a type error. */
export type LegalText = Readonly<Record<Locale, ComponentType<LegalContext>>>;
