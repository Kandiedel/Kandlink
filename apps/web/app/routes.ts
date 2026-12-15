import { index, route } from '@react-router/dev/routes';

import type { RouteConfig } from '@react-router/dev/routes';

export default [
  index('routes/home.tsx'),
  route('login', 'routes/login.tsx'),
  route('signup', 'routes/signup.tsx'),
  route('signup/done', 'routes/signup-done.tsx'),
  route('logout', 'routes/logout.tsx'),
  route('verify-email', 'routes/verify-email.tsx'),
  route('verify-email/resend', 'routes/verify-email-resend.ts'),
  route('forgot-password', 'routes/forgot-password.tsx'),
  route('forgot-password/sent', 'routes/forgot-password-sent.tsx'),
  route('reset-password', 'routes/reset-password.tsx'),
  route('links/new', 'routes/link-new.tsx'),
  route('links/:id', 'routes/link.tsx'),
  route('links/:id/qr.svg', 'routes/link-qr.ts'),
  route('links/:id/stats', 'routes/link-stats.tsx'),
  route('links/:id/edit', 'routes/link-edit.tsx'),
  route('links/:id/delete', 'routes/link-delete.tsx'),
  route('stats', 'routes/stats.tsx'),
  route('account', 'routes/account.tsx'),
  route('account/password', 'routes/account-password.tsx'),
  route('account/sessions', 'routes/account-sessions.tsx'),
  route('account/username', 'routes/account-username.tsx'),
  route('account/email', 'routes/account-email.tsx'),
  route('account/export', 'routes/account-export.ts'),
  route('account/delete', 'routes/account-delete.tsx'),
  route('confirm-email-change', 'routes/confirm-email-change.tsx'),
  route('preferences', 'routes/preferences.tsx'),
  route('manifest.webmanifest', 'routes/manifest.ts'),
  route('*', 'routes/not-found.tsx'),
] satisfies RouteConfig;
