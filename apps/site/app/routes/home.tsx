import { Button, cx, Ticket } from '@kandlink/ui';
import { Link } from 'react-router';

import { PageMeta } from '../components/PageMeta.tsx';
import { SiteLayout } from '../components/SiteLayout.tsx';
import { useTranslator } from '../lib/i18n.ts';
import { apiExample, sampleCode, shorteningExample } from '../lib/landing.ts';
import { useSite } from '../lib/site.ts';
import { slot, withSlots } from '../lib/slots.tsx';
import styles from './home.module.css';

import type { SiteData } from '../lib/site.ts';

/**
 * The start page. One figure carries it: lines that run into one point, the way the three
 * shapes of the logo meet and a long address becomes a short link. Every domain, number and
 * key prefix on it comes from the configuration.
 */
export default function Home() {
  const site = useSite();
  return (
    <SiteLayout width="wide">
      <PageMeta path="/" />
      <Hero site={site} />
      <Steps site={site} />
      <Privacy site={site} />
      <Api site={site} />
    </SiteLayout>
  );
}

/**
 * Headline, the form that starts a link, and the figure. The form is a plain GET form to the
 * app: signed in, it opens the new-link form with the URL filled in; signed out, the sign-in
 * keeps the URL in its return path. It works without JavaScript.
 */
function Hero({ site }: { readonly site: SiteData }) {
  const { t } = useTranslator();
  return (
    <section className={styles.hero} aria-labelledby="home-title">
      <div className={styles.heroText}>
        <h1 id="home-title" className={styles.title}>
          {t('site.home.title')}
        </h1>
        <p className={styles.lead}>{t('site.home.lead', { host: site.product.shortLinkHost })}</p>
        <form method="get" action={site.links.newLink} className={styles.shorten} noValidate>
          <label htmlFor="home-url" className="visually-hidden">
            {t('site.home.form.label')}
          </label>
          <input
            id="home-url"
            type="url"
            name="url"
            className={styles.shortenInput}
            placeholder={t('site.home.form.placeholder')}
            inputMode="url"
            autoComplete="url"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={site.product.targetUrlMaxLength}
            aria-describedby="home-url-note"
          />
          <Button type="submit">{t('site.home.form.submit')}</Button>
        </form>
        <p id="home-url-note" className={styles.note}>
          {t('site.home.form.note')}
        </p>
      </div>
      <ShorteningFigure shortLinkHost={site.product.shortLinkHost} />
    </section>
  );
}

/**
 * Three fragments of a long address run into a point, and one short line leaves it: the
 * code, its length and how much shorter it is. Screen readers get the same as one sentence.
 */
function ShorteningFigure({ shortLinkHost }: { readonly shortLinkHost: string }) {
  const { t } = useTranslator();
  const example = shorteningExample(shortLinkHost);
  return (
    <figure
      className={styles.figure}
      role="img"
      aria-label={t('site.home.figure.label', {
        long: example.longLength,
        link: example.shortLink,
        short: example.shortLength,
      })}
    >
      <div className={styles.figureLines} aria-hidden="true">
        <svg className={styles.lineArt} viewBox="0 0 100 100" preserveAspectRatio="none">
          <path d="M0 14 C50 14 50 50 100 50" />
          <path d="M0 50 L100 50" />
          <path d="M0 86 C50 86 50 50 100 50" />
        </svg>
        <span className={cx(styles.fragment, styles.fragmentTop)}>{example.path}</span>
        <span className={cx(styles.fragment, styles.fragmentMiddle)}>{example.query}</span>
        <span className={cx(styles.fragment, styles.fragmentBottom)}>
          {t('site.home.figure.characters', { count: example.longLength })}
        </span>
        <span className={styles.figureDot} />
      </div>
      <div className={styles.figureResult} aria-hidden="true">
        <span className={styles.figureAccent} />
        <span className={styles.figureCode}>
          <span className={styles.code}>{sampleCode}</span>
          <span className={styles.saving}>
            {t('site.home.figure.saving', {
              short: example.shortLength,
              percent: example.percentSaved,
            })}
          </span>
        </span>
      </div>
    </figure>
  );
}

function Steps({ site }: { readonly site: SiteData }) {
  const { t } = useTranslator();
  const steps = [
    {
      key: 'paste',
      title: t('site.home.steps.paste.title'),
      body: withSlots(t('site.home.steps.paste.body', { example: slot('example') }), {
        example: (
          <code className={styles.inlineCode}>{`${site.product.shortLinkHost}/launch-day`}</code>
        ),
      }),
    },
    {
      key: 'share',
      title: t('site.home.steps.share.title'),
      body: withSlots(t('site.home.steps.share.body', { key: slot('key') }), {
        key: <kbd className={styles.key}>c</kbd>,
      }),
    },
    {
      key: 'measure',
      title: t('site.home.steps.measure.title'),
      body: t('site.home.steps.measure.body'),
    },
  ];
  return (
    <section className={styles.section} aria-labelledby="home-steps">
      <h2 id="home-steps" className={styles.sectionTitle}>
        {t('site.home.steps.title')}
      </h2>
      <div className={styles.stepsLine} aria-hidden="true">
        <svg className={styles.lineArt} viewBox="0 0 100 100" preserveAspectRatio="none">
          <path d="M0 15 C50 15 50 50 100 50" />
          <path d="M0 85 C50 85 50 50 100 50" />
        </svg>
        <span className={styles.stepsDot} />
        <span className={styles.stepsRest} />
      </div>
      <ol className={styles.steps}>
        {steps.map((step, index) => (
          <li key={step.key} className={styles.step}>
            <span className={styles.stepNumber} aria-hidden="true">
              {String(index + 1).padStart(2, '0')}
            </span>
            <h3 className={styles.stepTitle}>{step.title}</h3>
            <p className={styles.stepBody}>{step.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Privacy({ site }: { readonly site: SiteData }) {
  const { t } = useTranslator();
  const rows = [
    [t('site.home.privacy.ipAddress'), t('site.home.privacy.ipAddressValue')],
    [t('site.home.privacy.referrer'), t('site.home.privacy.referrerValue')],
    [t('site.home.privacy.country'), t('site.home.privacy.countryValue')],
    [t('site.home.privacy.device'), t('site.home.privacy.deviceValue')],
    [t('site.home.privacy.visitHash'), t('site.home.privacy.visitHashValue')],
  ] as const;
  return (
    <section className={cx(styles.section, styles.split)} aria-labelledby="home-privacy">
      <div className={styles.splitText}>
        <h2 id="home-privacy" className={styles.sectionTitle}>
          {t('site.home.privacy.title')}
        </h2>
        <p className={styles.sectionBody}>
          {t('site.home.privacy.body', { days: site.product.clickRetentionDays })}
        </p>
      </div>
      <Ticket className={styles.stored}>
        <h3 className={styles.storedTitle}>{t('site.home.privacy.stored')}</h3>
        <dl className={styles.storedList}>
          {rows.map(([term, value]) => (
            <div key={term} className={styles.storedRow}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </Ticket>
    </section>
  );
}

/** The REST API in one request. The reference it links to arrives with the docs (step 19). */
function Api({ site }: { readonly site: SiteData }) {
  const { t } = useTranslator();
  const example = apiExample(site.product);
  return (
    <section className={cx(styles.section, styles.split)} aria-labelledby="home-api">
      <div className={styles.splitText}>
        <h2 id="home-api" className={styles.sectionTitle}>
          {t('site.home.api.title')}
        </h2>
        <p className={styles.sectionBody}>{t('site.home.api.body')}</p>
        <Link to="/docs/api" className={cx(styles.reference, 'text-action')}>
          {t('site.home.api.reference')}
          <span className={styles.arrow} aria-hidden="true">
            →
          </span>
        </Link>
      </div>
      <figure className={styles.codeFigure}>
        <figcaption className="visually-hidden">{t('site.home.api.example')}</figcaption>
        <pre className={styles.codeBlock}>
          <code>
            {`curl -X POST ${example.endpoint} \\\n`}
            {`  -H "Authorization: Bearer ${example.maskedKey}" \\\n`}
            {'  -H "Content-Type: application/json" \\\n'}
            {`  -d '{"targetUrl":"https://example.org/…"}'\n\n`}
            <span className={styles.codeComment}># 201 Created</span>
            {'\n{ "code": '}
            <span className={styles.codeValue}>{`"${sampleCode}"`}</span>
            {`, "shortUrl": "${example.shortUrl}", … }`}
          </code>
        </pre>
      </figure>
    </section>
  );
}
