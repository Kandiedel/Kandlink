import { Placeholder } from '../components/LegalPage.tsx';

import type { LegalContext, LegalText } from './legal.ts';

/** When the privacy policy last changed. */
export const privacyUpdated = '2026-12-15';

/** The DB-IP licence (CC BY 4.0) requires this credit wherever the data is used. */
const dbIpUrl = 'https://db-ip.com';

function PrivacyEn({ brandName, hosts }: LegalContext) {
  return (
    <>
      <p>
        This policy explains which personal data {brandName} processes when you visit {hosts.site},
        use the web app on {hosts.app} or the API on {hosts.api}, and when someone opens a short
        link on {hosts.shortLink}. We collect as little as we can: no advertising, no tracking
        across websites, no analytics services and no content from other providers. Fonts and images
        are served by our own servers.
      </p>

      <h2>Controller</h2>
      <p>
        <Placeholder>Name, address and email address of the controller</Placeholder>
        <br />
        Data protection officer, if one is required:{' '}
        <Placeholder>Name and contact details</Placeholder>
      </p>

      <h2>Hosting and server logs</h2>
      <p>
        Our services run on servers of <Placeholder>hosting provider, location</Placeholder>, who
        processes data on our behalf under a data processing agreement. To deliver pages and defend
        against attacks, our servers handle your IP address with every request. Our application logs
        never contain full IP addresses: where an address is logged at all (for example after a
        failed sign-in), it is shortened to its first three blocks (IPv4) or its first 48 bits
        (IPv6). Logs never contain passwords, tokens or email addresses. Logs are kept for{' '}
        <Placeholder>retention period of the server logs</Placeholder>. Legal basis: our legitimate
        interest in secure and stable operation (Art. 6(1)(f) GDPR).
      </p>

      <h2>Cookies</h2>
      <p>We only set cookies that are needed for the function you use:</p>
      <ul>
        <li>
          <code>lang</code> and <code>theme</code> store the language and appearance you chose, for
          one year. They are shared by {hosts.site} and {hosts.app} and are only set when you change
          a setting.
        </li>
        <li>
          On {hosts.app}: a session cookie that keeps you signed in (it ends after 7 days without
          use and after 30 days at the latest, or when you sign out) and a cookie that protects
          forms against forgery, which ends when you close the browser.
        </li>
      </ul>
      <p>
        These cookies are strictly necessary for the service you request (§ 25(2) TDDDG) and need no
        consent. We do not use cookies for tracking or advertising.
      </p>

      <h2>Account</h2>
      <p>
        To create an account we need your email address, a username and a password. We store the
        password only as an Argon2id hash. To check whether a new password appears in known data
        breaches, we send the first five characters of its SHA-1 hash to Have I Been Pwned; neither
        the password nor its full hash leaves our servers. For each signed-in device we keep the
        time of the last activity and a coarse description of the browser and operating system, so
        that you can see and end your sessions. Legal basis: the contract with you (Art. 6(1)(b)
        GDPR).
      </p>
      <p>
        You can export all data of your account as a JSON file and delete your account at any time
        in the account settings. Deleting the account removes your links, their statistics, your API
        keys and your sessions at once.
      </p>

      <h2>Emails</h2>
      <p>
        We send emails that belong to your account: confirmation and reset links, notices about
        changes to your account and about blocked links. We use{' '}
        <Placeholder>Resend, Inc., address</Placeholder> to deliver them, who receives your address
        and the content of the email and processes them on our behalf.{' '}
        <Placeholder>
          Safeguards for the transfer to the USA, e.g. the EU-U.S. Data Privacy Framework or
          standard contractual clauses
        </Placeholder>
        . Links in emails are valid for 24 hours and can be used once. Legal basis: Art. 6(1)(b)
        GDPR.
      </p>

      <h2>Short links and statistics</h2>
      <p>
        A short link contains the target address and, if you add them, a title and an expiry date.
        Anyone who has the short link can open it and reach the target.
      </p>
      <p>
        When someone opens a short link, we count the click for the owner of the link. We never
        store the IP address. A click record holds:
      </p>
      <ul>
        <li>the link and the time,</li>
        <li>the host name of the referring page, never its path or query,</li>
        <li>the device type and the family of browser and operating system, without versions,</li>
        <li>
          the country, looked up on our own server from the IP address in a local database (IP
          geolocation by{' '}
          <a href={dbIpUrl} className="text-action">
            DB-IP
          </a>
          , licensed under CC BY 4.0), if the operator has installed it,
        </li>
        <li>
          a visitor hash: a SHA-256 value of the IP address and the browser identification, mixed
          with a random value that changes every day and is deleted after two days. It only lets us
          count unique visitors per day. Visitors cannot be recognised on another day or traced back
          to an address.
        </li>
      </ul>
      <p>
        Bots and link previews are not counted. Click records are kept for 90 days (the operator can
        change this), then reduced to daily totals per link without any visitor hash. Legal basis:
        our legitimate interest and that of link owners in knowing how their links are used (Art.
        6(1)(f) GDPR).
      </p>

      <h2>API</h2>
      <p>
        API keys are stored only as hashes, together with their scope and the time of their last
        use. Requests to the API are processed like requests to the web app.
      </p>

      <h2>Protection against abuse</h2>
      <p>
        To limit how often forms, sign-ins and links can be used, we count requests per client. The
        counters are stored under a keyed hash of the IP address, never the address itself, and
        expire after at most two of their time windows (a few minutes to a day). Legal basis: Art.
        6(1)(f) GDPR.
      </p>
      <p>
        Anyone can report a short link as abusive. A report holds the link, a category and the
        description you write; we store nothing about the person who sends it. Please do not include
        personal data in the description. Reports are deleted 90 days after they were resolved.
      </p>

      <h2>How long we keep data</h2>
      <ul>
        <li>Account data: until you delete the account.</li>
        <li>
          Sessions, confirmation and reset links, and email changes that were not confirmed: we
          delete them every day once they have expired or been used.
        </li>
        <li>Click records: 90 days, then daily totals (see above).</li>
        <li>Resolved abuse reports: 90 days.</li>
        <li>Emails waiting to be sent: deleted after they were sent.</li>
      </ul>

      <h2>Your rights</h2>
      <p>
        You have the right to access your data, to have it corrected or deleted, to restrict its
        processing, to receive it in a portable format and to object to processing based on our
        legitimate interest (Art. 15 to 21 GDPR). Write to the controller named above. You can also
        complain to a data protection supervisory authority, for example{' '}
        <Placeholder>the authority responsible for the operator</Placeholder>.
      </p>
    </>
  );
}

function PrivacyDe({ brandName, hosts }: LegalContext) {
  return (
    <>
      <p>
        Diese Erklärung beschreibt, welche personenbezogenen Daten {brandName} verarbeitet, wenn du{' '}
        {hosts.site} besuchst, die Web-App auf {hosts.app} oder die API auf {hosts.api} nutzt und
        wenn jemand einen Kurzlink auf {hosts.shortLink} öffnet. Wir erheben so wenig wie möglich:
        keine Werbung, kein websiteübergreifendes Tracking, keine Analysedienste und keine Inhalte
        anderer Anbieter. Schriften und Bilder kommen von unseren eigenen Servern.
      </p>

      <h2>Verantwortliche Stelle</h2>
      <p>
        <Placeholder>Name, Anschrift und E-Mail-Adresse der verantwortlichen Stelle</Placeholder>
        <br />
        Datenschutzbeauftragte Person, falls erforderlich:{' '}
        <Placeholder>Name und Kontaktdaten</Placeholder>
      </p>

      <h2>Hosting und Server-Logs</h2>
      <p>
        Unsere Dienste laufen auf Servern von <Placeholder>Hosting-Anbieter, Standort</Placeholder>,
        der Daten in unserem Auftrag auf Grundlage eines Auftragsverarbeitungsvertrags verarbeitet.
        Um Seiten auszuliefern und Angriffe abzuwehren, verarbeiten unsere Server bei jeder Anfrage
        deine IP-Adresse. Unsere Anwendungs-Logs enthalten nie vollständige IP-Adressen: Wird eine
        Adresse überhaupt protokolliert (etwa nach einer fehlgeschlagenen Anmeldung), wird sie auf
        die ersten drei Blöcke (IPv4) bzw. die ersten 48 Bit (IPv6) gekürzt. Logs enthalten nie
        Passwörter, Tokens oder E-Mail-Adressen. Logs werden{' '}
        <Placeholder>Speicherdauer der Server-Logs</Placeholder> aufbewahrt. Rechtsgrundlage: unser
        berechtigtes Interesse an einem sicheren und stabilen Betrieb (Art. 6 Abs. 1 lit. f DSGVO).
      </p>

      <h2>Cookies</h2>
      <p>Wir setzen nur Cookies, die für die genutzte Funktion nötig sind:</p>
      <ul>
        <li>
          <code>lang</code> und <code>theme</code> speichern die gewählte Sprache und Darstellung
          für ein Jahr. {hosts.site} und {hosts.app} teilen sie, und sie werden nur gesetzt, wenn du
          eine Einstellung änderst.
        </li>
        <li>
          Auf {hosts.app}: ein Sitzungs-Cookie, das dich angemeldet hält (es endet nach 7 Tagen ohne
          Nutzung und spätestens nach 30 Tagen oder beim Abmelden), und ein Cookie, das Formulare
          vor Fälschung schützt und mit dem Schließen des Browsers endet.
        </li>
      </ul>
      <p>
        Diese Cookies sind für den gewünschten Dienst unbedingt erforderlich (§ 25 Abs. 2 TDDDG) und
        brauchen keine Einwilligung. Cookies für Tracking oder Werbung verwenden wir nicht.
      </p>

      <h2>Konto</h2>
      <p>
        Für ein Konto brauchen wir deine E-Mail-Adresse, einen Benutzernamen und ein Passwort. Das
        Passwort speichern wir nur als Argon2id-Hash. Um zu prüfen, ob ein neues Passwort in
        bekannten Datenlecks vorkommt, senden wir die ersten fünf Zeichen seines SHA-1-Hashes an
        Have I Been Pwned; weder das Passwort noch sein vollständiger Hash verlassen unsere Server.
        Zu jedem angemeldeten Gerät speichern wir den Zeitpunkt der letzten Aktivität und eine grobe
        Beschreibung von Browser und Betriebssystem, damit du deine Sitzungen sehen und beenden
        kannst. Rechtsgrundlage: der Vertrag mit dir (Art. 6 Abs. 1 lit. b DSGVO).
      </p>
      <p>
        In den Kontoeinstellungen kannst du jederzeit alle Daten deines Kontos als JSON-Datei
        exportieren und dein Konto löschen. Mit dem Konto werden sofort deine Links, ihre
        Statistiken, deine API-Schlüssel und deine Sitzungen gelöscht.
      </p>

      <h2>E-Mails</h2>
      <p>
        Wir senden E-Mails, die zu deinem Konto gehören: Bestätigungs- und Zurücksetzungslinks sowie
        Hinweise auf Änderungen an deinem Konto und auf gesperrte Links. Für den Versand nutzen wir{' '}
        <Placeholder>Resend, Inc., Anschrift</Placeholder>, die deine Adresse und den Inhalt der
        E-Mail erhalten und in unserem Auftrag verarbeiten.{' '}
        <Placeholder>
          Garantien für die Übermittlung in die USA, z. B. EU-U.S. Data Privacy Framework oder
          Standardvertragsklauseln
        </Placeholder>
        . Links in E-Mails gelten 24 Stunden und funktionieren einmal. Rechtsgrundlage: Art. 6 Abs.
        1 lit. b DSGVO.
      </p>

      <h2>Kurzlinks und Statistik</h2>
      <p>
        Ein Kurzlink enthält die Zieladresse und, falls angegeben, einen Titel und ein Ablaufdatum.
        Wer den Kurzlink kennt, kann ihn öffnen und gelangt zum Ziel.
      </p>
      <p>
        Öffnet jemand einen Kurzlink, zählen wir den Aufruf für die Person, der der Link gehört. Die
        IP-Adresse speichern wir nie. Ein Aufruf enthält:
      </p>
      <ul>
        <li>den Link und den Zeitpunkt,</li>
        <li>den Hostnamen der verweisenden Seite, nie Pfad oder Parameter,</li>
        <li>den Gerätetyp und die Familie von Browser und Betriebssystem, ohne Versionen,</li>
        <li>
          das Land, das unser eigener Server aus der IP-Adresse in einer lokalen Datenbank ermittelt
          (IP-Geolokalisierung von{' '}
          <a href={dbIpUrl} className="text-action">
            DB-IP
          </a>
          , lizenziert unter CC BY 4.0), sofern sie installiert ist,
        </li>
        <li>
          einen Besuchs-Hash: einen SHA-256-Wert aus IP-Adresse und Browserkennung, gemischt mit
          einem Zufallswert, der täglich wechselt und nach zwei Tagen gelöscht wird. Er dient nur
          dazu, eindeutige Besuche pro Tag zu zählen. Besuchende lassen sich an einem anderen Tag
          nicht wiedererkennen und nicht auf eine Adresse zurückführen.
        </li>
      </ul>
      <p>
        Bots und Link-Vorschauen werden nicht gezählt. Aufrufe werden 90 Tage gespeichert (die
        betreibende Stelle kann das ändern) und danach zu Tagessummen je Link ohne Besuchs-Hash
        zusammengefasst. Rechtsgrundlage: unser berechtigtes Interesse und das der Link-Inhabenden,
        zu wissen, wie ihre Links genutzt werden (Art. 6 Abs. 1 lit. f DSGVO).
      </p>

      <h2>API</h2>
      <p>
        API-Schlüssel speichern wir nur als Hash, zusammen mit ihrem Umfang und dem Zeitpunkt ihrer
        letzten Nutzung. Anfragen an die API verarbeiten wir wie Anfragen an die Web-App.
      </p>

      <h2>Schutz vor Missbrauch</h2>
      <p>
        Um zu begrenzen, wie oft Formulare, Anmeldungen und Links genutzt werden können, zählen wir
        Anfragen je Client. Die Zähler werden unter einem mit Schlüssel gebildeten Hash der
        IP-Adresse gespeichert, nie unter der Adresse selbst, und verfallen nach höchstens zwei
        ihrer Zeitfenster (wenige Minuten bis ein Tag). Rechtsgrundlage: Art. 6 Abs. 1 lit. f DSGVO.
      </p>
      <p>
        Jede Person kann einen Kurzlink als missbräuchlich melden. Eine Meldung enthält den Link,
        eine Kategorie und die Beschreibung, die du schreibst; über die meldende Person speichern
        wir nichts. Bitte schreib keine personenbezogenen Daten in die Beschreibung. Meldungen
        werden 90 Tage nach ihrer Erledigung gelöscht.
      </p>

      <h2>Wie lange wir Daten speichern</h2>
      <ul>
        <li>Kontodaten: bis du das Konto löschst.</li>
        <li>
          Sitzungen, Bestätigungs- und Zurücksetzungslinks sowie nicht bestätigte E-Mail-Änderungen:
          Wir löschen sie täglich, sobald sie abgelaufen oder benutzt sind.
        </li>
        <li>Aufrufe: 90 Tage, danach Tagessummen (siehe oben).</li>
        <li>Erledigte Missbrauchsmeldungen: 90 Tage.</li>
        <li>Zu sendende E-Mails: gelöscht, sobald sie versandt sind.</li>
      </ul>

      <h2>Deine Rechte</h2>
      <p>
        Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung und
        Datenübertragbarkeit sowie das Recht, einer Verarbeitung auf Grundlage unseres berechtigten
        Interesses zu widersprechen (Art. 15 bis 21 DSGVO). Wende dich dazu an die oben genannte
        verantwortliche Stelle. Außerdem kannst du dich bei einer Datenschutz-Aufsichtsbehörde
        beschweren, zum Beispiel bei{' '}
        <Placeholder>der für die betreibende Stelle zuständigen Behörde</Placeholder>.
      </p>
    </>
  );
}

export const privacyText: LegalText = { en: PrivacyEn, de: PrivacyDe };
