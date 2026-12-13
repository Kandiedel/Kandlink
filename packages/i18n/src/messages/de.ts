import { plural } from '../plural.ts';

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
  auth: {
    fields: {
      email: 'E-Mail-Adresse',
      username: 'Benutzername',
      usernameHint: '3 bis 30 Zeichen: Kleinbuchstaben, Ziffern, Bindestrich und Unterstrich.',
      password: 'Passwort',
      newPasswordHint: 'Mindestens 12 Zeichen. Ein Satz aus mehreren Wörtern ist leicht zu merken.',
      identifier: 'E-Mail-Adresse oder Benutzername',
    },
    errors: {
      email: {
        invalid: 'Gib eine gültige E-Mail-Adresse ein, zum Beispiel name@example.com.',
      },
      username: {
        invalid: 'Verwende 3 bis 30 Kleinbuchstaben, Ziffern, Bindestriche oder Unterstriche.',
        reserved: 'Dieser Benutzername ist reserviert. Wähle einen anderen.',
        taken: 'Dieser Benutzername ist schon vergeben. Wähle einen anderen.',
      },
      identifier: {
        required: 'Gib deine E-Mail-Adresse oder deinen Benutzernamen ein.',
      },
      password: {
        required: 'Gib dein Passwort ein.',
        tooShort: 'Verwende mindestens 12 Zeichen.',
        tooLong: 'Verwende höchstens 256 Zeichen.',
        breached:
          'Dieses Passwort taucht in einem bekannten Datenleck auf, deshalb probieren Angreifer es zuerst. Wähle ein anderes.',
      },
    },
    signIn: {
      title: 'Anmelden',
      submit: 'Anmelden',
      busy: 'Anmeldung läuft',
      failed: 'E-Mail-Adresse, Benutzername oder Passwort stimmen nicht.',
      noAccount: 'Noch kein Konto?',
      signUpLink: 'Konto erstellen',
    },
    signUp: {
      title: 'Konto erstellen',
      submit: 'Konto erstellen',
      busy: 'Konto wird erstellt',
      haveAccount: 'Schon ein Konto?',
      signInLink: 'Anmelden',
    },
    signUpDone: {
      title: 'Schau in dein Postfach',
      body: 'Wenn die Adresse für ein neues Konto genutzt werden kann, ist ein Bestätigungslink unterwegs. Du kannst dich sofort anmelden; mit der Bestätigung kannst du Links erstellen.',
      signInLink: 'Zur Anmeldung',
    },
    signOut: 'Abmelden',
    verifyEmail: {
      title: 'Bestätige deine E-Mail-Adresse',
      body: 'Bestätige die Adresse deines Kontos mit dem Button unten.',
      submit: 'E-Mail-Adresse bestätigen',
      busy: 'Wird bestätigt',
      doneTitle: 'E-Mail-Adresse bestätigt',
      doneBody: 'Danke. Du kannst jetzt Kurzlinks erstellen.',
      invalidTitle: 'Dieser Link funktioniert nicht mehr',
      invalidBody:
        'Jeder Link funktioniert nur einmal und läuft nach einem Tag ab, und eine neuere E-Mail ersetzt ältere Links. Melde dich an, um einen neuen Link anzufordern.',
      continueLink: 'Zu deinen Links',
      signInLink: 'Zur Anmeldung',
    },
  },
  home: {
    title: 'Links',
    signedInAs: 'Angemeldet als',
    accountLabel: 'Konto',
    emptyTitle: 'Noch keine Links',
    emptyBody: 'Die Kurzlinks, die du erstellst, erscheinen hier.',
    verification: {
      title: 'Bestätige deine E-Mail-Adresse',
      body: 'Wir haben einen Link an {email} geschickt. Bestätige die Adresse, um Kurzlinks zu erstellen.',
      resend: 'Neuen Link senden',
      busy: 'Wird gesendet',
      sent: 'Ein neuer Link ist unterwegs. Schau in dein Postfach und in den Spam-Ordner.',
    },
  },
  mail: {
    footer: {
      reason: 'Du bekommst diese E-Mail, weil ein {brand}-Konto diese Adresse verwendet.',
      product: '{brand} · ein Produkt von {parent}',
    },
    accountExists: {
      subject: 'Dein {brand}-Konto gibt es schon',
      preview: 'Jemand wollte sich mit dieser Adresse erneut registrieren.',
      greeting: 'Hallo {username},',
      body: 'Gerade hat jemand versucht, mit dieser E-Mail-Adresse ein neues {brand}-Konto anzulegen. Dein bestehendes Konto bleibt unverändert, ein neues wurde nicht angelegt.',
      ifYou: 'Wenn du das warst, melde dich einfach mit deinem bestehenden Konto an.',
      ifNotYou:
        'Wenn du es nicht warst, kannst du diese E-Mail ignorieren. Auf diesem Weg bekommt niemand Zugriff auf dein Konto.',
      action: 'Anmelden',
    },
    emailVerification: {
      subject: 'Bestätige deine E-Mail-Adresse für {brand}',
      preview: 'Ein Klick bestätigt diese Adresse für dein {brand}-Konto.',
      greeting: 'Hallo {username},',
      body: 'Bitte bestätige, dass diese E-Mail-Adresse zu deinem {brand}-Konto gehört. Danach kannst du Kurzlinks erstellen.',
      validity: plural({
        one: 'Der Link funktioniert einmal und {count} Stunde lang.',
        other: 'Der Link funktioniert einmal und {count} Stunden lang.',
      }),
      ifNotYou:
        'Wenn du kein Konto angelegt hast, kannst du diese E-Mail ignorieren. Ohne Bestätigung bleibt die Adresse unbestätigt.',
      action: 'E-Mail-Adresse bestätigen',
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
