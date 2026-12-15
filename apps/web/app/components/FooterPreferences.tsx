import { locales, themes } from '@kandlink/i18n';
import { Form, useLocation } from 'react-router';

import { usePreferences, useTranslator } from '../lib/i18n.ts';
import { CsrfField } from './CsrfField.tsx';
import styles from './FooterPreferences.module.css';

import type { Theme } from '@kandlink/i18n';

/** Language codes as the footer shows them, in alphabetical order: DE / EN. */
const localeOrder = [...locales].sort();

/**
 * Language and theme switchers in the look of the website's footer: "DE / EN · ◐ ☾ ☀". The
 * same control as apps/site/app/components/PreferencesForm.tsx, so the pages for signed-out
 * visitors end like the website does; here every form carries the CSRF token. Plain forms:
 * without JavaScript each button posts and the server redirects back; with JavaScript React
 * Router submits in the background and the page updates in place.
 *
 * The theme has one icon button per choice (system, dark, light); the active one is lit, so
 * it is always clear what is set, even when "system" already looks dark.
 */
export function FooterPreferences({ className }: { readonly className?: string | undefined }) {
  const { locale, theme } = usePreferences();
  const { t } = useTranslator();
  const location = useLocation();
  const returnTo = `${location.pathname}${location.search}`;

  return (
    <section
      className={[styles.preferences, className].filter(Boolean).join(' ')}
      aria-label={t('preferences.title')}
    >
      <Form method="post" action="/preferences" preventScrollReset className={styles.form}>
        <CsrfField />
        <input type="hidden" name="returnTo" value={returnTo} />
        <fieldset className={styles.languages}>
          <legend className="visually-hidden">{t('preferences.language.label')}</legend>
          {localeOrder.map((option, index) => (
            <span key={option} className={styles.language}>
              {index > 0 && (
                <span className={styles.slash} aria-hidden="true">
                  /
                </span>
              )}
              <button
                type="submit"
                name="locale"
                value={option}
                lang={option}
                aria-pressed={option === locale}
                className={styles.code}
              >
                {option.toUpperCase()}
                <span className="visually-hidden">
                  {' '}
                  {t(`preferences.language.option.${option}`)}
                </span>
              </button>
            </span>
          ))}
        </fieldset>
      </Form>
      <span className={styles.dot} aria-hidden="true">
        ·
      </span>
      <Form method="post" action="/preferences" preventScrollReset className={styles.form}>
        <CsrfField />
        <input type="hidden" name="returnTo" value={returnTo} />
        <fieldset className={styles.themes}>
          <legend className="visually-hidden">{t('preferences.theme.label')}</legend>
          {themes.map((option) => {
            const label = t(`preferences.theme.option.${option}`);
            return (
              <button
                key={option}
                type="submit"
                name="theme"
                value={option}
                aria-label={label}
                aria-pressed={option === theme}
                className={styles.theme}
              >
                <ThemeIcon theme={option} />
                <span className={styles.tooltip} aria-hidden="true">
                  {label}
                </span>
              </button>
            );
          })}
        </fieldset>
      </Form>
    </section>
  );
}

/** System: a half filled circle (the design's ◐). Dark: a crescent moon. Light: a sun. */
function ThemeIcon({ theme }: { readonly theme: Theme }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="13"
      height="13"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      {theme === 'system' && (
        <>
          <circle cx="8" cy="8" r="6.25" />
          <path d="M8 1.75a6.25 6.25 0 0 1 0 12.5z" fill="currentColor" stroke="none" />
        </>
      )}
      {theme === 'dark' && <path d="M13.5 9.6A5.75 5.75 0 1 1 6.4 2.5a4.5 4.5 0 0 0 7.1 7.1z" />}
      {theme === 'light' && (
        <>
          <circle cx="8" cy="8" r="2.75" />
          <path d="M8 1.25v1.5M8 13.25v1.5M1.25 8h1.5M13.25 8h1.5M3.2 3.2l1.06 1.06M11.74 11.74l1.06 1.06M3.2 12.8l1.06-1.06M11.74 4.26l1.06-1.06" />
        </>
      )}
    </svg>
  );
}
