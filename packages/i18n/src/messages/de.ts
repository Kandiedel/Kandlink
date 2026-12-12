import type { CatalogShape } from '../types.ts';
import type { en } from './en.ts';

/** German texts. The shape must match the English catalog exactly. */
export const de = {
  errors: {
    home: 'Zur Startseite',
    notFound: {
      title: 'Seite nicht gefunden',
      body: 'Diese Adresse gibt es nicht oder nicht mehr. Prüfe sie auf Tippfehler oder fang auf der Startseite neu an.',
    },
    tooManyRequests: {
      title: 'Zu viele Anfragen',
      body: 'Du hast in kurzer Zeit mehr Anfragen gesendet, als wir annehmen. Warte eine Minute und versuch es dann noch einmal.',
    },
    request: {
      title: 'Anfrage nicht verarbeitet',
      body: 'Die Anfrage konnte nicht verarbeitet werden. Geh zurück und versuch es noch einmal.',
    },
    unavailable: {
      title: 'Vorübergehend nicht verfügbar',
      body: 'Diese Funktion ist gerade kurz nicht verfügbar. Bitte versuch es in ein paar Minuten noch einmal.',
    },
    server: {
      title: 'Etwas ist schiefgelaufen',
      body: 'Bei uns ist ein unerwarteter Fehler aufgetreten. Er wurde protokolliert. Bitte versuch es gleich noch einmal.',
    },
  },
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
} as const satisfies CatalogShape<typeof en>;
