import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { rename, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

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
        // Cloudflare Pages 子目录自定义 404 仅识别 <dir>/404.html，不识别 <dir>/404/index.html
        'astro:build:done': async ({ dir }) => {
          const outDir = fileURLToPath(dir);
          for (const locale of ['zh', 'zh-hant']) {
            const nestedDir = `${outDir}${locale}/404`;
            const nestedHtml = `${nestedDir}/index.html`;
            const targetHtml = `${outDir}${locale}/404.html`;
            try {
              await rename(nestedHtml, targetHtml);
              await rm(nestedDir, { recursive: true, force: true });
            } catch (err) {
              if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') continue;
              throw err;
            }
          }
        },
      },
    },
    sitemap({
      filter: (page) => !/\/404\/?$/.test(new URL(page).pathname),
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
