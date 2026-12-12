/**
 * Colour tokens for both themes. Values and rules are documented in docs/design.md;
 * test/tokens.test.ts enforces the WCAG contrast requirements stated there.
 */
export const themeNames = ['dark', 'light'] as const;
export type ThemeName = (typeof themeNames)[number];

/**
 * Without an explicit choice the theme follows the system setting (see css.ts). This palette
 * applies when the system gives no answer, i.e. in browsers without `prefers-color-scheme`.
 */
export const fallbackTheme: ThemeName = 'dark';

/**
 * Token names in the order they are emitted. Notes on use:
 * `line` and `line-strong` are decorative only; `control-border` identifies controls (3:1);
 * `faint` is for decorative marks such as inactive sparklines, never for text;
 * `ticket-error` is the destructive colour on the ticket surface, which uses the opposite
 * theme's background; `scrim` is the backdrop behind dialogs and sheets.
 */
export const colorTokenNames = [
  'bg',
  'surface',
  'surface-2',
  'line',
  'line-strong',
  'control-border',
  'faint',
  'text',
  'text-2',
  'muted',
  'accent',
  'accent-hover',
  'on-accent',
  'error',
  'ticket',
  'ticket-text',
  'ticket-muted',
  'ticket-error',
  'scrim',
  'shadow-overlay',
] as const;

export type ColorTokenName = (typeof colorTokenNames)[number];
export type ColorTokens = Readonly<Record<ColorTokenName, string>>;

export const colors: Readonly<Record<ThemeName, ColorTokens>> = {
  dark: {
    bg: '#121214',
    surface: '#1a1a1e',
    'surface-2': '#222227',
    line: '#26262b',
    'line-strong': '#3a3a40',
    'control-border': '#706f77',
    faint: '#5a5a61',
    text: '#eeedea',
    'text-2': '#c6c5c1',
    muted: '#94939a',
    accent: '#7c9cff',
    'accent-hover': '#9bb3ff',
    'on-accent': '#121214',
    error: '#ff8a80',
    ticket: '#eeedea',
    'ticket-text': '#151417',
    'ticket-muted': '#67666d',
    'ticket-error': '#b3261e',
    scrim: 'rgb(0 0 0 / 0.6)',
    'shadow-overlay': '0 12px 32px rgb(0 0 0 / 0.45)',
  },
  light: {
    bg: '#f5f3ee',
    surface: '#ffffff',
    'surface-2': '#eceae4',
    line: '#dad8d1',
    'line-strong': '#c9c7c0',
    'control-border': '#807e85',
    faint: '#a3a2a8',
    text: '#151417',
    'text-2': '#3b3a3f',
    muted: '#67666d',
    accent: '#2f55d4',
    'accent-hover': '#2546b5',
    'on-accent': '#ffffff',
    error: '#b3261e',
    ticket: '#151417',
    'ticket-text': '#f5f3ee',
    'ticket-muted': '#b4b3b9',
    'ticket-error': '#ff8a80',
    scrim: 'rgb(21 20 23 / 0.45)',
    'shadow-overlay': '0 12px 32px rgb(21 20 23 / 0.18)',
  },
};
