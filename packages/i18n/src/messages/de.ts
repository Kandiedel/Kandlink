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
} as const satisfies CatalogShape<typeof en>;
