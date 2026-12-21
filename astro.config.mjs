import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://solenapp.org',
  output: 'static',
  trailingSlash: 'ignore',
  integrations: [
    {
      name: 'installer-downloads',
      hooks: {
        'astro:config:setup': ({ command, injectRoute }) => {
          if (command === 'dev') {
            injectRoute({ pattern: '/dl/[platform]', entrypoint: './delivery/dev-route.ts', prerender: false });
            injectRoute({ pattern: '/mirror/plugins/[...path]', entrypoint: './delivery/plugin-mirror-dev-route.ts', prerender: false });
          }
        },
      },
    },
    sitemap({
      i18n: {
        defaultLocale: 'en',
        locales: {
          en: 'en-US',
          zh: 'zh-CN',
          'zh-hant': 'zh-Hant',
        },
      },
    }),
  ],
});
