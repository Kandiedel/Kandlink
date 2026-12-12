import { useEffect, useState, useSyncExternalStore } from 'react';

import {
  breakpoints,
  colorTokenNames,
  colors,
  contrastRatio,
  cuts,
  LogoMark,
  radii,
  spacing,
  themeNames,
  Ticket,
  typeScale,
  Wordmark,
} from '../src/index.ts';
import { Components } from './Components.tsx';
import { DataComponents } from './DataComponents.tsx';
import { OverlayComponents } from './OverlayComponents.tsx';
import styles from './preview.module.css';

import type { ThemeName } from '../src/index.ts';

/** `system` mirrors the apps: no forced theme, the stylesheet follows the device setting. */
const previewThemes = ['system', ...themeNames] as const;
type PreviewTheme = (typeof previewThemes)[number];

const lightQuery = '(prefers-color-scheme: light)';

function subscribeToSystemTheme(onChange: () => void): () => void {
  const query = window.matchMedia(lightQuery);
  query.addEventListener('change', onChange);
  return () => {
    query.removeEventListener('change', onChange);
  };
}

function useSystemTheme(): ThemeName {
  return useSyncExternalStore(subscribeToSystemTheme, () =>
    window.matchMedia(lightQuery).matches ? 'light' : 'dark',
  );
}

const TEXT_TOKENS = ['text', 'text-2', 'muted', 'accent', 'error'] as const;

function ThemeSwitch({
  theme,
  onChange,
}: {
  readonly theme: PreviewTheme;
  readonly onChange: (theme: PreviewTheme) => void;
}) {
  return (
    <fieldset className={styles.switch}>
      <legend className="visually-hidden">Theme</legend>
      {previewThemes.map((name) => (
        <label key={name} className={styles.switchOption}>
          <input
            type="radio"
            name="theme"
            value={name}
            checked={theme === name}
            onChange={() => {
              onChange(name);
            }}
          />
          {name}
        </label>
      ))}
    </fieldset>
  );
}

function Swatches({ theme }: { readonly theme: ThemeName }) {
  const palette = colors[theme];
  return (
    <ul className={styles.swatches}>
      {colorTokenNames.map((name) => {
        const value = palette[name];
        const isHex = value.startsWith('#');
        const ratio =
          isHex && TEXT_TOKENS.some((token) => token === name)
            ? contrastRatio(value, palette.bg).toFixed(1)
            : undefined;
        return (
          <li key={name} className={styles.swatch}>
            <span
              className={styles.chip}
              style={{
                background: isHex ? value : undefined,
                boxShadow: isHex ? undefined : value,
              }}
            />
            <code>--color-{name}</code>
            <code className={styles.muted}>{value}</code>
            {ratio === undefined ? null : <code className={styles.muted}>{ratio}:1 on bg</code>}
          </li>
        );
      })}
    </ul>
  );
}

export function App() {
  const [theme, setTheme] = useState<PreviewTheme>('system');
  const systemTheme = useSystemTheme();
  const paletteTheme = theme === 'system' ? systemTheme : theme;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Wordmark name={__BRAND_NAME__} size="md" />
        <span className={styles.rule} aria-hidden="true" />
        <ThemeSwitch theme={theme} onChange={setTheme} />
      </header>

      <section className={styles.section} aria-labelledby="logo">
        <h2 id="logo">Logo</h2>
        <div className={styles.row}>
          {[16, 20, 32, 64, 128].map((size) => (
            <LogoMark key={size} label={`${__BRAND_NAME__} ${String(size)} px`} height={size} />
          ))}
        </div>
        <div className={styles.row}>
          <Wordmark name={__BRAND_NAME__} size="sm" />
          <Wordmark name={__BRAND_NAME__} size="lg" />
          <Wordmark name={__BRAND_NAME__} size="xl" />
        </div>
        <Ticket className={styles.logoTicket}>
          <Wordmark name={__BRAND_NAME__} size="lg" />
        </Ticket>
      </section>

      <section className={styles.section} aria-labelledby="colors">
        <h2 id="colors">Colours ({paletteTheme})</h2>
        <Swatches theme={paletteTheme} />
      </section>

      <section className={styles.section} aria-labelledby="type">
        <h2 id="type">Type scale</h2>
        <ul className={styles.typeList}>
          {Object.entries(typeScale).map(([name, step]) => (
            <li key={name} className={styles.typeRow}>
              <code className={styles.muted}>
                {name} · {step.min}–{step.max} px
              </code>
              <span
                className={name === 'code-lg' ? styles.mono : undefined}
                style={{
                  fontSize: `var(--text-${name}-size)`,
                  lineHeight: `var(--text-${name}-line-height)`,
                  letterSpacing: `var(--text-${name}-tracking)`,
                }}
              >
                {name === 'code-lg' ? 'k7xQp2m 4 812' : 'Short links, precise numbers'}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.section} aria-labelledby="shape">
        <h2 id="shape">Shape</h2>
        <div className={styles.row}>
          {Object.entries(radii)
            .filter(([name]) => name !== 'round')
            .map(([name]) => (
              <div
                key={name}
                className={styles.shape}
                style={{ borderRadius: `var(--radius-${name})` }}
              >
                <code>radius-{name}</code>
              </div>
            ))}
          {Object.keys(cuts).map((name) => (
            <div key={name} className={styles.cut} style={{ clipPath: `var(--clip-cut-${name})` }}>
              <code>cut-{name}</code>
            </div>
          ))}
          <div className={styles.tear}>
            <code>tear</code>
          </div>
        </div>
      </section>

      <Components />
      <DataComponents />
      <OverlayComponents />

      <section className={styles.section} aria-labelledby="spacing">
        <h2 id="spacing">Spacing and breakpoints</h2>
        <ul className={styles.spacing}>
          {Object.entries(spacing).map(([name, px]) => (
            <li key={name}>
              <span className={styles.bar} style={{ width: `var(--space-${name})` }} />
              <code>
                space-{name} · {px} px
              </code>
            </li>
          ))}
        </ul>
        <p className={styles.muted}>
          Breakpoints:{' '}
          {Object.entries(breakpoints)
            .map(([name, px]) => `${name} ${String(px)} px`)
            .join(' · ')}
        </p>
      </section>
    </main>
  );
}
