// Dev server for the component preview (`pnpm ui:preview`). It is a development tool only
// and is never deployed. The brand name comes from the central configuration in .env.
import { fileURLToPath } from 'node:url';

import { loadSiteConfig } from '@kandlink/site-config';
import { defineConfig, loadEnv } from 'vite';

const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig(({ mode }) => {
  const site = loadSiteConfig(loadEnv(mode, repositoryRoot, ''));
  return {
    root: fileURLToPath(new URL('preview', import.meta.url)),
    define: {
      __BRAND_NAME__: JSON.stringify(site.brand.name),
    },
    server: { host: 'localhost', port: 5180, strictPort: true },
  };
});
