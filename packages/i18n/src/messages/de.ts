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
        required: 'Gib deine E-Mail-Adresse ein.',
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
      forgotPasswordLink: 'Passwort vergessen?',
      passwordChanged:
        'Dein Passwort wurde geändert, und alle Geräte wurden abgemeldet. Melde dich mit dem neuen Passwort an.',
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
    forgotPassword: {
      title: 'Passwort zurücksetzen',
      body: 'Gib die E-Mail-Adresse deines Kontos ein. Wir schicken dir einen Link, mit dem du ein neues Passwort wählst.',
      submit: 'Link senden',
      busy: 'Wird gesendet',
      remembered: 'Doch wieder eingefallen?',
      signInLink: 'Anmelden',
    },
    forgotPasswordSent: {
      title: 'Schau in dein Postfach',
      body: plural({
        one: 'Wenn ein Konto diese Adresse verwendet, ist ein Link für ein neues Passwort unterwegs. Er funktioniert einmal und {count} Minute lang. Schau auch in den Spam-Ordner.',
        other:
          'Wenn ein Konto diese Adresse verwendet, ist ein Link für ein neues Passwort unterwegs. Er funktioniert einmal und {count} Minuten lang. Schau auch in den Spam-Ordner.',
      }),
      signInLink: 'Zur Anmeldung',
    },
    resetPassword: {
      title: 'Wähle ein neues Passwort',
      body: 'Nach der Änderung werden alle Geräte abgemeldet, die bei deinem Konto angemeldet sind.',
      newPassword: 'Neues Passwort',
      submit: 'Neues Passwort speichern',
      busy: 'Wird gespeichert',
      invalidTitle: 'Dieser Link funktioniert nicht mehr',
      invalidBody: plural({
        one: 'Jeder Link funktioniert nur einmal und {count} Minute lang, und eine neuere E-Mail ersetzt ältere Links. Fordere einen neuen Link an, wenn du noch einen brauchst.',
        other:
          'Jeder Link funktioniert nur einmal und {count} Minuten lang, und eine neuere E-Mail ersetzt ältere Links. Fordere einen neuen Link an, wenn du noch einen brauchst.',
      }),
      requestLink: 'Neuen Link anfordern',
    },
  },
  nav: {
    label: 'App',
    links: 'Links',
    stats: 'Statistik',
    account: 'Konto',
  },
  account: {
    title: 'Konto',
    signedInAs: 'Angemeldet als',
    email: 'E-Mail-Adresse',
    username: 'Benutzername',
    signOutTitle: 'Abmelden',
    signOutBody: 'Beendet die Sitzung auf diesem Gerät. Deine anderen Geräte bleiben angemeldet.',
  },
  stats: {
    title: 'Statistik',
    chartTitle: {
      '24h': 'Klicks auf alle Links pro Stunde, letzte 24 Stunden',
      '7d': 'Klicks auf alle Links pro Tag, letzte 7 Tage',
      '30d': 'Klicks auf alle Links pro Tag, letzte 30 Tage',
      all: 'Klicks auf alle Links pro Tag',
    },
    chartTitleWeeks: 'Klicks auf alle Links pro Woche',
    empty: 'In diesem Zeitraum wurde keiner deiner Links geklickt.',
    topTitle: 'Meistgeklickte Links',
    topEmpty: 'Noch keine Klicks.',
    topClicks: plural({ one: '{count} Klick', other: '{count} Klicks' }),
  },
  home: {
    title: 'Links',
    verification: {
      title: 'Bestätige deine E-Mail-Adresse',
      body: 'Wir haben einen Link an {email} geschickt. Bestätige die Adresse, um Kurzlinks zu erstellen.',
      resend: 'Neuen Link senden',
      busy: 'Wird gesendet',
      sent: 'Ein neuer Link ist unterwegs. Schau in dein Postfach und in den Spam-Ordner.',
    },
  },
  links: {
    create: {
      title: 'Link kürzen',
      moreOptions: 'Alias, Titel und Ablauf',
      submit: 'Kürzen',
      busy: 'Wird gekürzt',
    },
    fields: {
      targetUrl: 'Lange URL',
      targetUrlHint:
        'Die Adresse, zu der der Kurzlink führt, zum Beispiel https://example.com/seite.',
      alias: 'Eigener Alias (optional)',
      aliasHint:
        '3 bis 50 Zeichen: Kleinbuchstaben, Ziffern und Bindestriche. Leer lassen für einen zufälligen Code.',
      title: 'Titel (optional)',
      titleHint: 'Nur du siehst ihn. Höchstens {count} Zeichen.',
      expiresAt: 'Läuft ab (optional)',
      expiresAtHint: 'Leer lassen für einen Link, der nie abläuft.',
      timeZone: 'Zeitzone: {timeZone}.',
      state: 'Status',
      stateActive: 'Aktiv: Der Kurzlink führt zur langen URL',
      stateDisabled: 'Pausiert: Besucher sehen stattdessen einen Hinweis',
    },
    errors: {
      targetUrl: {
        required: 'Gib die lange URL ein.',
        invalid: 'Gib eine vollständige Webadresse ein, zum Beispiel https://example.com/seite.',
        scheme: 'Nur Webadressen mit https:// oder http:// können gekürzt werden.',
        credentials: 'Entferne Benutzername und Passwort aus der Adresse.',
        tooLong: 'Verwende höchstens 2.048 Zeichen.',
        ownDomain: 'Links auf diesen Dienst selbst können nicht gekürzt werden.',
        blocked: 'Links auf diese Domain können nicht gekürzt werden.',
      },
      alias: {
        invalid:
          'Verwende 3 bis 50 Kleinbuchstaben, Ziffern oder einzelne Bindestriche, nicht am Anfang oder Ende.',
        reserved: 'Dieser Alias ist reserviert. Wähle einen anderen.',
        taken: 'Dieser Alias ist schon vergeben. Wähle einen anderen.',
      },
      title: {
        tooLong: 'Verwende höchstens 200 Zeichen.',
      },
      expiresAt: {
        invalid: 'Gib ein gültiges Datum mit Uhrzeit ein.',
        past: 'Wähle einen Zeitpunkt in der Zukunft.',
      },
      status: {
        invalid: 'Wähle, ob der Link aktiv oder pausiert ist.',
      },
      confirm: {
        mismatch: 'Gib den Code genau so ein, wie er angezeigt wird.',
      },
    },
    states: {
      active: 'Aktiv',
      expired: 'Abgelaufen',
      disabled: 'Pausiert',
      alias: 'Alias',
    },
    new: {
      title: 'Neuer Link',
      button: 'Neuer Link',
    },
    list: {
      title: 'Deine Links',
      emptyTitle: 'Noch keine Links',
      emptyBody: 'Die Kurzlinks, die du erstellst, erscheinen hier.',
      emptyAction: 'Ersten Link kürzen',
      filterLabel: 'Anzeigen',
      filters: {
        all: 'Alle',
        active: 'Aktiv',
        expired: 'Abgelaufen',
        disabled: 'Pausiert',
      },
      searchLabel: 'Links durchsuchen',
      searchPlaceholder: 'Nach Code, URL oder Titel suchen',
      sortLabel: 'Sortieren nach',
      sorts: {
        newest: 'Neueste zuerst',
        oldest: 'Älteste zuerst',
        clicks: 'Meiste Klicks',
        code: 'Code A–Z',
      },
      apply: 'Anwenden',
      results: plural({ one: '{count} Link', other: '{count} Links' }),
      noMatchTitle: 'Keine passenden Links',
      noMatchBody: 'Versuch einen anderen Suchbegriff oder zeig alle Links an.',
      reset: 'Alle Links anzeigen',
      columns: {
        code: 'Kurzlink',
        target: 'Lange URL',
        trend: 'Letzte 14 Tage',
        clicks: 'Klicks',
        actions: 'Aktionen',
      },
      actions: 'Aktionen für {code}',
      open: 'Details',
      edit: 'Bearbeiten',
      delete: 'Löschen',
      pagination: 'Seiten',
      previous: 'Vorherige Seite',
      next: 'Nächste Seite',
      pageOf: 'Seite {page} von {count}',
    },
    copy: {
      button: 'Kopieren',
      label: 'Kurzlink kopieren',
      done: '{short} kopiert',
      failed: 'Kopieren hat nicht geklappt. Markiere den Kurzlink und kopiere ihn selbst.',
    },
    qr: {
      menu: 'QR-Code',
      title: 'QR-Code',
      alt: 'QR-Code für {short}',
      body: 'Wer ihn scannt, landet auf {short}. Er funktioniert weiter, wenn du die lange URL änderst.',
      download: 'SVG herunterladen',
    },
    dialog: {
      close: 'Schließen',
    },
    shortcuts: {
      button: 'Tastenkürzel',
      title: 'Tastenkürzel',
      body: 'Sie funktionieren in der Linkliste, solange kein Textfeld den Fokus hat.',
      search: 'Links durchsuchen',
      newLink: 'Neuer Link',
      next: 'Nächster Link',
      previous: 'Vorheriger Link',
      open: 'Ausgewählten Link öffnen',
      copy: 'Seinen Kurzlink kopieren',
      edit: 'Ihn bearbeiten',
      close: 'Dialog schließen',
      help: 'Diese Liste anzeigen',
      enter: 'Enter',
      escape: 'Esc',
    },
    preview: {
      label: 'Vorschau:',
      close: 'Schließen',
      clicks: 'Klicks gesamt',
      recent: 'Letzte 14 Tage',
      details: 'Details',
      statistics: 'Statistik',
    },
    ticket: {
      short: 'Kurzlink',
      long: 'Lange URL',
      comparison: 'Aus {long} Zeichen werden {short}.',
    },
    page: {
      back: 'Alle Links',
      created: 'Dein Kurzlink ist fertig.',
      saved: 'Deine Änderungen sind gespeichert.',
      state: 'Status',
      expires: 'Läuft ab',
      never: 'Nie',
      createdAt: 'Erstellt',
      edit: 'Link bearbeiten',
      delete: 'Link löschen',
      statistics: 'Statistik',
    },
    edit: {
      title: '{code} bearbeiten',
      heading: 'Bearbeiten:',
      body: 'Der Kurzcode bleibt gleich. Änderungen wirken sofort.',
      submit: 'Änderungen speichern',
      busy: 'Wird gespeichert',
      cancel: 'Zurück zum Link',
    },
    delete: {
      title: '{code} löschen',
      heading: 'Löschen:',
      body: 'Der Kurzlink funktioniert dann nicht mehr, und seine Klicks werden gelöscht. Sein Code wird nie wieder vergeben. Das lässt sich nicht rückgängig machen.',
      confirmLabel: 'Gib {code} zur Bestätigung ein',
      submit: 'Link löschen',
      busy: 'Wird gelöscht',
      cancel: 'Zurück zum Link',
      done: 'Der Link wurde gelöscht.',
    },
    stats: {
      title: 'Statistik: {short}',
      heading: 'Statistik',
      back: 'Zurück zum Link',
      rangeLabel: 'Zeitraum',
      ranges: {
        '24h': '24 Stunden',
        '7d': '7 Tage',
        '30d': '30 Tage',
        all: 'Gesamt',
      },
      chartTitle: {
        '24h': 'Klicks pro Stunde, letzte 24 Stunden',
        '7d': 'Klicks pro Tag, letzte 7 Tage',
        '30d': 'Klicks pro Tag, letzte 30 Tage',
        all: 'Klicks pro Tag seit Erstellung des Links',
      },
      chartTitleWeeks: 'Klicks pro Woche seit Erstellung des Links',
      clicks: 'Klicks',
      clickCount: plural({ one: '{count} Klick', other: '{count} Klicks' }),
      visitors: 'Besuchende pro Tag, summiert',
      visitorsHint:
        'Wer an zwei Tagen klickt, zählt doppelt. Besuche werden nicht über Tage hinweg verfolgt.',
      period: {
        hour: 'Stunde',
        day: 'Tag',
        week: 'Woche ab',
      },
      weekOf: 'Woche ab {date}',
      showTable: 'Als Tabelle zeigen',
      utcDays: 'Tage und Wochen richten sich nach UTC.',
      utcHours: 'Stunden in UTC.',
      empty: 'In diesem Zeitraum gab es noch keine Klicks.',
      breakdownsTitle: 'Woher die Klicks kommen',
      dimensions: {
        referrer: 'Verweisende Seiten',
        country: 'Länder',
        device_type: 'Geräte',
        browser: 'Browser',
        os: 'Betriebssysteme',
      },
      share: 'Anteil',
      unknown: 'Unbekannt',
      noReferrer: 'Direkt oder unbekannt',
      other: 'Sonstige',
      devices: {
        desktop: 'Desktop',
        mobile: 'Mobil',
        tablet: 'Tablet',
        other: 'Sonstige',
      },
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
    passwordReset: {
      subject: 'Setze dein {brand}-Passwort zurück',
      preview: 'Wähle ein neues Passwort für dein {brand}-Konto.',
      greeting: 'Hallo {username},',
      body: 'Jemand möchte das Passwort deines {brand}-Kontos zurücksetzen. Mit dem Button unten wählst du ein neues.',
      validity: plural({
        one: 'Der Link funktioniert einmal und {count} Minute lang.',
        other: 'Der Link funktioniert einmal und {count} Minuten lang.',
      }),
      ifNotYou:
        'Wenn du das nicht angefordert hast, kannst du diese E-Mail ignorieren. Dein Passwort bleibt unverändert.',
      action: 'Neues Passwort wählen',
    },
    passwordChanged: {
      subject: 'Dein {brand}-Passwort wurde geändert',
      preview: 'Alle Geräte wurden von deinem Konto abgemeldet.',
      greeting: 'Hallo {username},',
      body: 'Das Passwort deines {brand}-Kontos wurde gerade über einen Link zum Zurücksetzen geändert, und alle Geräte wurden abgemeldet.',
      ifYou: 'Wenn du das warst, musst du nichts weiter tun.',
      ifNotYou:
        'Wenn du es nicht warst, setze dein Passwort sofort zurück und prüfe, wer Zugriff auf dein E-Mail-Postfach hat.',
      action: 'Passwort zurücksetzen',
    },
  },
  redirect: {
    shortLink: 'Kurzlink',
    home: 'Zu {brandName}',
    notFound: {
      title: 'Diesen Kurzlink gibt es nicht',
      body: 'Prüfe die Adresse auf Tippfehler: Bei Kurzcodes zählt die Groß- und Kleinschreibung. Vielleicht wurde der Link auch gelöscht.',
    },
    expired: {
      title: 'Dieser Kurzlink ist abgelaufen',
      body: 'Für diesen Link wurde ein Ablaufdatum festgelegt, und das ist vorbei. Frag die Person, die ihn geteilt hat, nach einem aktuellen Link.',
    },
    disabled: {
      title: 'Dieser Kurzlink ist pausiert',
      body: 'Der Link wurde vorerst pausiert. Versuch es später noch einmal oder frag die Person, die ihn geteilt hat.',
    },
    tooManyRequests: {
      title: 'Zu viele Anfragen',
      body: 'Warte einen Moment und öffne den Link dann noch einmal.',
    },
    unavailable: {
      title: 'Vorübergehend nicht erreichbar',
      body: 'Der Kurzlink konnte gerade nicht nachgeschlagen werden. Versuch es gleich noch einmal.',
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
