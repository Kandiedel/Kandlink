import type { CatalogShape } from '../types.ts';
import type { en } from './en.ts';

/** German texts. The shape must match the English catalog exactly. */
export const de = {
  preferences: {
    title: 'Einstellungen',
    language: {
      label: 'Sprache',
      option: {
        en: 'English',
        de: 'Deutsch',
      },
    },
    theme: {
      label: 'Darstellung',
      option: {
        system: 'System',
        dark: 'Dunkel',
        light: 'Hell',
      },
    },
  },
  errorPage: {
    notFound: {
      title: 'Seite nicht gefunden',
      text: 'Diese Adresse gibt es nicht (mehr). Prüfe die Schreibweise oder starte auf der Startseite neu.',
    },
    unexpected: {
      title: 'Etwas ist schiefgelaufen',
      text: 'Die Seite konnte nicht geladen werden. Versuch es gleich noch einmal.',
    },
    home: 'Zur Startseite',
  },
} as const satisfies CatalogShape<typeof en>;
