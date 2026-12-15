import { Placeholder } from '../components/LegalPage.tsx';

import type { LegalContext, LegalText } from './legal.ts';

/** When the imprint text last changed. */
export const imprintUpdated = '2026-12-15';

function ImprintEn({ brandName, hosts, reportAbuseUrl }: LegalContext) {
  return (
    <>
      <p>
        Information about the provider of {brandName} ({hosts.site}, {hosts.app}, {hosts.api} and{' '}
        {hosts.shortLink}).
      </p>
      <h2>Provider</h2>
      <address>
        <Placeholder>Name of the operator (person or company with legal form)</Placeholder>
        <br />
        <Placeholder>Street and number</Placeholder>
        <br />
        <Placeholder>Postcode and town</Placeholder>
        <br />
        <Placeholder>Country</Placeholder>
      </address>
      <h2>Contact</h2>
      <p>
        Email: <Placeholder>Email address</Placeholder>
        <br />
        Phone or other fast way of contact: <Placeholder>Phone number or contact form</Placeholder>
      </p>
      <h2>Register and VAT</h2>
      <p>
        Only if they apply: commercial register, court and number:{' '}
        <Placeholder>Register entry</Placeholder>. VAT identification number:{' '}
        <Placeholder>VAT ID</Placeholder>.
      </p>
      <h2>Responsible for the content</h2>
      <p>
        <Placeholder>Name and address of the person responsible for editorial content</Placeholder>
      </p>
      <h2>Links created by users</h2>
      <p>
        Short links on {hosts.shortLink} are created by users and lead to websites of third parties.
        We do not check the target of a link before it is used and are not responsible for its
        content. If a short link leads to illegal or harmful content, please{' '}
        <a href={reportAbuseUrl}>report the link</a>, and we will review it.
      </p>
      <h2>Dispute resolution</h2>
      <p>
        <Placeholder>
          Statement on consumer dispute resolution, if the operator is required to make one
        </Placeholder>
      </p>
    </>
  );
}

function ImprintDe({ brandName, hosts, reportAbuseUrl }: LegalContext) {
  return (
    <>
      <p>
        Angaben zum Anbieter von {brandName} ({hosts.site}, {hosts.app}, {hosts.api} und{' '}
        {hosts.shortLink}) nach § 5 Digitale-Dienste-Gesetz (DDG).
      </p>
      <h2>Anbieter</h2>
      <address>
        <Placeholder>Name der betreibenden Person oder Firma mit Rechtsform</Placeholder>
        <br />
        <Placeholder>Straße und Hausnummer</Placeholder>
        <br />
        <Placeholder>Postleitzahl und Ort</Placeholder>
        <br />
        <Placeholder>Land</Placeholder>
      </address>
      <h2>Kontakt</h2>
      <p>
        E-Mail: <Placeholder>E-Mail-Adresse</Placeholder>
        <br />
        Telefon oder ein anderer schneller Kontaktweg:{' '}
        <Placeholder>Telefonnummer oder Kontaktformular</Placeholder>
      </p>
      <h2>Register und Umsatzsteuer</h2>
      <p>
        Nur falls zutreffend: Registergericht und Registernummer:{' '}
        <Placeholder>Registereintrag</Placeholder>. Umsatzsteuer-Identifikationsnummer nach § 27a
        UStG: <Placeholder>USt-IdNr.</Placeholder>.
      </p>
      <h2>Verantwortlich für den Inhalt</h2>
      <p>
        Verantwortlich nach § 18 Abs. 2 MStV:{' '}
        <Placeholder>Name und Anschrift der verantwortlichen Person</Placeholder>
      </p>
      <h2>Links von Nutzenden</h2>
      <p>
        Kurzlinks auf {hosts.shortLink} werden von Nutzenden angelegt und führen zu Websites
        Dritter. Wir prüfen das Ziel eines Links nicht, bevor er verwendet wird, und sind für dessen
        Inhalte nicht verantwortlich. Führt ein Kurzlink zu rechtswidrigen oder schädlichen
        Inhalten, <a href={reportAbuseUrl}>melde den Link bitte</a>. Wir prüfen jede Meldung.
      </p>
      <h2>Streitbeilegung</h2>
      <p>
        <Placeholder>
          Hinweis zur Verbraucherstreitbeilegung (§ 36 VSBG), falls er erforderlich ist
        </Placeholder>
      </p>
    </>
  );
}

export const imprintText: LegalText = { en: ImprintEn, de: ImprintDe };
