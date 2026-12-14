import { plural } from '../plural.ts';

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
    tooManyRequests: {
      title: 'Too many requests',
      body: 'You sent more requests than we accept in a short time. Wait a minute, then try again.',
    },
    request: {
      title: 'Request not processed',
      body: 'The request could not be processed. Go back and try again.',
    },
    unavailable: {
      title: 'Temporarily unavailable',
      body: 'This function is unavailable for a moment. Please try again in a few minutes.',
    },
    server: {
      title: 'Something went wrong',
      body: 'An unexpected error occurred on our side. It has been logged. Please try again in a moment.',
    },
  },
  auth: {
    fields: {
      email: 'Email address',
      username: 'Username',
      usernameHint: '3 to 30 characters: lowercase letters, digits, hyphen and underscore.',
      password: 'Password',
      newPasswordHint: 'At least 12 characters. A phrase of several words is easy to remember.',
      identifier: 'Email address or username',
    },
    errors: {
      email: {
        required: 'Enter your email address.',
        invalid: 'Enter a valid email address, for example name@example.com.',
      },
      username: {
        invalid: 'Use 3 to 30 lowercase letters, digits, hyphens or underscores.',
        reserved: 'This username is reserved. Choose another one.',
        taken: 'This username is already taken. Choose another one.',
      },
      identifier: {
        required: 'Enter your email address or username.',
      },
      password: {
        required: 'Enter your password.',
        tooShort: 'Use at least 12 characters.',
        tooLong: 'Use at most 256 characters.',
        breached:
          'This password appears in a known data breach, so attackers try it first. Choose another one.',
      },
    },
    signIn: {
      title: 'Sign in',
      submit: 'Sign in',
      busy: 'Signing in',
      failed: 'The email address, username or password is not correct.',
      noAccount: 'No account yet?',
      signUpLink: 'Create an account',
      forgotPasswordLink: 'Forgot your password?',
      passwordChanged:
        'Your password has been changed, and every device was signed out. Sign in with the new password.',
    },
    signUp: {
      title: 'Create an account',
      submit: 'Create account',
      busy: 'Creating account',
      haveAccount: 'Already have an account?',
      signInLink: 'Sign in',
    },
    signUpDone: {
      title: 'Check your inbox',
      body: 'If the address can be used for a new account, a confirmation link is on its way. You can sign in right away; confirming the address unlocks creating links.',
      signInLink: 'Go to sign in',
    },
    signOut: 'Sign out',
    verifyEmail: {
      title: 'Confirm your email address',
      body: 'Confirm the address of your account with the button below.',
      submit: 'Confirm email address',
      busy: 'Confirming',
      doneTitle: 'Email address confirmed',
      doneBody: 'Thank you. You can now create short links.',
      invalidTitle: 'This link no longer works',
      invalidBody:
        'Each link works only once and expires after a day, and a newer email replaces older links. Sign in to request a new link.',
      continueLink: 'Go to your links',
      signInLink: 'Go to sign in',
    },
    forgotPassword: {
      title: 'Reset your password',
      body: 'Enter the email address of your account. We will send you a link to choose a new password.',
      submit: 'Send link',
      busy: 'Sending',
      remembered: 'Remembered it?',
      signInLink: 'Sign in',
    },
    forgotPasswordSent: {
      title: 'Check your inbox',
      body: plural({
        one: 'If an account uses this address, a link to choose a new password is on its way. It works once and for {count} minute. Check your spam folder too.',
        other:
          'If an account uses this address, a link to choose a new password is on its way. It works once and for {count} minutes. Check your spam folder too.',
      }),
      signInLink: 'Go to sign in',
    },
    resetPassword: {
      title: 'Choose a new password',
      body: 'After the change, every device that is signed in to your account is signed out.',
      newPassword: 'New password',
      submit: 'Save new password',
      busy: 'Saving',
      invalidTitle: 'This link no longer works',
      invalidBody: plural({
        one: 'Each link works only once and for {count} minute, and a newer email replaces older links. Request a new link if you still need one.',
        other:
          'Each link works only once and for {count} minutes, and a newer email replaces older links. Request a new link if you still need one.',
      }),
      requestLink: 'Request a new link',
    },
  },
  nav: {
    label: 'App',
    links: 'Links',
    stats: 'Statistics',
    account: 'Account',
  },
  account: {
    title: 'Account',
    signedInAs: 'Signed in as',
    email: 'Email address',
    username: 'Username',
    signOutTitle: 'Sign out',
    signOutBody: 'Ends the session on this device. Your other devices stay signed in.',
  },
  stats: {
    title: 'Statistics',
    chartTitle: {
      '24h': 'Clicks on all links per hour, last 24 hours',
      '7d': 'Clicks on all links per day, last 7 days',
      '30d': 'Clicks on all links per day, last 30 days',
      all: 'Clicks on all links per day',
    },
    chartTitleWeeks: 'Clicks on all links per week',
    empty: 'None of your links was clicked in this time range.',
    topTitle: 'Most clicked links',
    topEmpty: 'No clicks yet.',
    topClicks: plural({ one: '{count} click', other: '{count} clicks' }),
  },
  home: {
    title: 'Links',
    verification: {
      title: 'Confirm your email address',
      body: 'We sent a link to {email}. Confirm the address to create short links.',
      resend: 'Send a new link',
      busy: 'Sending',
      sent: 'A new link is on its way. Check your inbox and your spam folder.',
    },
  },
  links: {
    create: {
      title: 'Shorten a link',
      moreOptions: 'Alias, title and expiry',
      submit: 'Shorten',
      busy: 'Shortening',
    },
    fields: {
      targetUrl: 'Long URL',
      targetUrlHint: 'The address the short link leads to, for example https://example.com/page.',
      alias: 'Custom alias (optional)',
      aliasHint:
        '3 to 50 characters: lowercase letters, digits and hyphens. Leave empty for a random code.',
      title: 'Title (optional)',
      titleHint: 'Only you see it. At most {count} characters.',
      expiresAt: 'Expires (optional)',
      expiresAtHint: 'Leave empty for a link that never expires.',
      timeZone: 'Time zone: {timeZone}.',
      state: 'State',
      stateActive: 'Active: the short link leads to the long URL',
      stateDisabled: 'Paused: visitors see a notice instead',
    },
    errors: {
      targetUrl: {
        required: 'Enter the long URL.',
        invalid: 'Enter a complete web address, for example https://example.com/page.',
        scheme: 'Only web addresses starting with https:// or http:// can be shortened.',
        credentials: 'Remove the user name and password from the address.',
        tooLong: 'Use at most 2,048 characters.',
        ownDomain: 'Links to this service itself cannot be shortened.',
        blocked: 'Links to this domain cannot be shortened.',
      },
      alias: {
        invalid:
          'Use 3 to 50 lowercase letters, digits or single hyphens, not at the start or end.',
        reserved: 'This alias is reserved. Choose another one.',
        taken: 'This alias is already taken. Choose another one.',
      },
      title: {
        tooLong: 'Use at most 200 characters.',
      },
      expiresAt: {
        invalid: 'Enter a valid date and time.',
        past: 'Choose a time in the future.',
      },
      status: {
        invalid: 'Choose whether the link is active or paused.',
      },
      confirm: {
        mismatch: 'Type the code exactly as shown.',
      },
    },
    states: {
      active: 'Active',
      expired: 'Expired',
      disabled: 'Paused',
      alias: 'Alias',
    },
    new: {
      title: 'New link',
      button: 'New link',
    },
    list: {
      title: 'Your links',
      emptyTitle: 'No links yet',
      emptyBody: 'The short links you create will appear here.',
      emptyAction: 'Shorten your first link',
      filterLabel: 'Show',
      filters: {
        all: 'All',
        active: 'Active',
        expired: 'Expired',
        disabled: 'Paused',
      },
      searchLabel: 'Search links',
      searchPlaceholder: 'Search by code, URL or title',
      sortLabel: 'Sort by',
      sorts: {
        newest: 'Newest first',
        oldest: 'Oldest first',
        clicks: 'Most clicks',
        code: 'Code A–Z',
      },
      apply: 'Apply',
      results: plural({ one: '{count} link', other: '{count} links' }),
      noMatchTitle: 'No matching links',
      noMatchBody: 'Try another search term or show all links.',
      reset: 'Show all links',
      columns: {
        code: 'Short link',
        target: 'Long URL',
        trend: 'Last 14 days',
        clicks: 'Clicks',
        actions: 'Actions',
      },
      actions: 'Actions for {code}',
      open: 'Details',
      edit: 'Edit',
      delete: 'Delete',
      pagination: 'Pages',
      previous: 'Previous page',
      next: 'Next page',
      pageOf: 'Page {page} of {count}',
    },
    copy: {
      button: 'Copy',
      label: 'Copy short link',
      done: 'Copied {short}',
      failed: 'Could not copy. Select the short link and copy it yourself.',
    },
    qr: {
      menu: 'QR code',
      title: 'QR code',
      alt: 'QR code for {short}',
      body: 'Scanning it opens {short}. It keeps working when you change the long URL.',
      download: 'Download SVG',
    },
    dialog: {
      close: 'Close',
    },
    shortcuts: {
      button: 'Keyboard shortcuts',
      title: 'Keyboard shortcuts',
      body: 'They work on the list of links while no text field has the focus.',
      search: 'Search links',
      newLink: 'New link',
      next: 'Next link',
      previous: 'Previous link',
      open: 'Open the selected link',
      copy: 'Copy its short link',
      edit: 'Edit it',
      close: 'Close a dialog',
      help: 'Show this list',
      enter: 'Enter',
      escape: 'Esc',
    },
    preview: {
      label: 'Preview:',
      close: 'Close',
      clicks: 'Total clicks',
      recent: 'Last 14 days',
      details: 'Details',
      statistics: 'Statistics',
    },
    ticket: {
      short: 'Short link',
      long: 'Long URL',
      comparison: '{long} characters become {short}.',
    },
    page: {
      back: 'All links',
      created: 'Your short link is ready.',
      saved: 'Your changes are saved.',
      state: 'State',
      expires: 'Expires',
      never: 'Never',
      createdAt: 'Created',
      edit: 'Edit link',
      delete: 'Delete link',
      statistics: 'Statistics',
    },
    edit: {
      title: 'Edit {code}',
      heading: 'Edit:',
      body: 'The short code stays the same. Changes take effect right away.',
      submit: 'Save changes',
      busy: 'Saving',
      cancel: 'Back to the link',
    },
    delete: {
      title: 'Delete {code}',
      heading: 'Delete:',
      body: 'The short link stops working and its clicks are deleted. Its code is never given out again. This cannot be undone.',
      confirmLabel: 'Type {code} to confirm',
      submit: 'Delete link',
      busy: 'Deleting',
      cancel: 'Back to the link',
      done: 'The link was deleted.',
    },
    stats: {
      title: 'Statistics: {short}',
      heading: 'Statistics',
      back: 'Back to the link',
      rangeLabel: 'Time range',
      ranges: {
        '24h': '24 hours',
        '7d': '7 days',
        '30d': '30 days',
        all: 'All time',
      },
      chartTitle: {
        '24h': 'Clicks per hour, last 24 hours',
        '7d': 'Clicks per day, last 7 days',
        '30d': 'Clicks per day, last 30 days',
        all: 'Clicks per day since the link was created',
      },
      chartTitleWeeks: 'Clicks per week since the link was created',
      clicks: 'Clicks',
      clickCount: plural({ one: '{count} click', other: '{count} clicks' }),
      visitors: 'Visitors per day, added up',
      visitorsHint:
        'Someone who clicks on two days counts twice. Visitors are not tracked across days.',
      period: {
        hour: 'Hour',
        day: 'Day',
        week: 'Week from',
      },
      weekOf: 'Week from {date}',
      showTable: 'Show as table',
      utcDays: 'Days and weeks follow UTC.',
      utcHours: 'Hours in UTC.',
      empty: 'No clicks in this time range yet.',
      breakdownsTitle: 'Where the clicks come from',
      dimensions: {
        referrer: 'Referrers',
        country: 'Countries',
        device_type: 'Devices',
        browser: 'Browsers',
        os: 'Operating systems',
      },
      share: 'Share',
      unknown: 'Unknown',
      noReferrer: 'Direct or unknown',
      other: 'Other',
      devices: {
        desktop: 'Desktop',
        mobile: 'Mobile',
        tablet: 'Tablet',
        other: 'Other',
      },
    },
  },
  mail: {
    footer: {
      reason: 'You are receiving this email because a {brand} account uses this address.',
      product: '{brand} · a {parent} product',
    },
    accountExists: {
      subject: 'Your {brand} account already exists',
      preview: 'Someone tried to sign up again with this address.',
      greeting: 'Hi {username},',
      body: 'Someone just tried to create a new {brand} account with this email address. Your existing account is unchanged, and no new account was created.',
      ifYou: 'If that was you, sign in with your existing account.',
      ifNotYou:
        'If it was not you, you can ignore this email. Nobody gets access to your account this way.',
      action: 'Sign in',
    },
    emailVerification: {
      subject: 'Confirm your email address for {brand}',
      preview: 'One click confirms this address for your {brand} account.',
      greeting: 'Hi {username},',
      body: 'Please confirm that this email address belongs to your {brand} account. Once it is confirmed, you can create short links.',
      validity: plural({
        one: 'The link works once and for {count} hour.',
        other: 'The link works once and for {count} hours.',
      }),
      ifNotYou:
        'If you did not create an account, you can ignore this email. Without confirmation, the address stays unconfirmed.',
      action: 'Confirm email address',
    },
    passwordReset: {
      subject: 'Reset your {brand} password',
      preview: 'Choose a new password for your {brand} account.',
      greeting: 'Hi {username},',
      body: 'Someone asked to reset the password of your {brand} account. Choose a new password with the button below.',
      validity: plural({
        one: 'The link works once and for {count} minute.',
        other: 'The link works once and for {count} minutes.',
      }),
      ifNotYou:
        'If you did not ask for this, you can ignore this email. Your password stays the same.',
      action: 'Choose a new password',
    },
    passwordChanged: {
      subject: 'Your {brand} password was changed',
      preview: 'Every device was signed out of your account.',
      greeting: 'Hi {username},',
      body: 'The password of your {brand} account was just changed with a reset link, and every device was signed out.',
      ifYou: 'If that was you, there is nothing else to do.',
      ifNotYou:
        'If it was not you, reset your password right away and check who has access to your email inbox.',
      action: 'Reset password',
    },
  },
  redirect: {
    shortLink: 'Short link',
    home: 'Go to {brandName}',
    notFound: {
      title: 'This short link does not exist',
      body: 'Check the address for typos: short codes are case-sensitive. The link may also have been deleted.',
    },
    expired: {
      title: 'This short link has expired',
      body: 'Its owner gave it an end date, and that date has passed. Ask whoever shared it for a current link.',
    },
    disabled: {
      title: 'This short link is paused',
      body: 'Its owner has paused it for now. Try again later, or ask whoever shared it.',
    },
    tooManyRequests: {
      title: 'Too many requests',
      body: 'Wait a moment, then open the link again.',
    },
    unavailable: {
      title: 'Temporarily unavailable',
      body: 'The short link could not be looked up right now. Try again in a moment.',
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
