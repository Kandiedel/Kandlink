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
  errorPage: {
    notFound: {
      title: 'Page not found',
      text: 'This address does not exist (any more). Check the spelling or start over from the home page.',
    },
    unexpected: {
      title: 'Something went wrong',
      text: 'The page could not be loaded. Please try again in a moment.',
    },
    home: 'Go to the home page',
  },
} as const;
