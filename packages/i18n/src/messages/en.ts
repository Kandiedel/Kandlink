/**
 * English texts: the source catalog. Every key and every `{placeholder}` defined here must
 * exist in each translation. Messages are plain text, never HTML.
 */
export const en = {
  errors: {
    home: 'Go to the start page',
    notFound: {
      title: 'Page not found',
      body: 'This address does not exist or no longer exists. Check it for typos, or start over from the start page.',
    },
    request: {
      title: 'Request not processed',
      body: 'The request could not be processed. Go back and try again.',
    },
    server: {
      title: 'Something went wrong',
      body: 'An unexpected error occurred on our side. It has been logged. Please try again in a moment.',
    },
  },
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
