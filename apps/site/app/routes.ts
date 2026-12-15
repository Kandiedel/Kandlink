import { index, route } from '@react-router/dev/routes';

import type { RouteConfig } from '@react-router/dev/routes';

export default [
  index('routes/home.tsx'),
  route('imprint', 'routes/imprint.tsx'),
  route('privacy', 'routes/privacy.tsx'),
  route('preferences', 'routes/preferences.tsx'),
  route('*', 'routes/not-found.tsx'),
] satisfies RouteConfig;
