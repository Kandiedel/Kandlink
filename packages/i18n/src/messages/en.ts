/**
 * English texts: the source catalog. Every key and every `{placeholder}` defined here must
 * exist in each translation. Messages are plain text, never HTML.
 */
export const en = {
  preferences: {
    title: 'Preferences',
    language: {
      label: 'Language',
      option: {
        en: 'English',
        de: 'Deutsch',
      },
    },
    theme: {
      label: 'Theme',
      option: {
        system: 'System',
        dark: 'Dark',
        light: 'Light',
      },
    },
  },
} as const;
