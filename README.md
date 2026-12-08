# Solen Official Website (`solenapp.org` / `solen.sh`)

Static bilingual website for [Solen](https://github.com/solen-app/solen), built with Astro and designed for Cloudflare Pages.

## Local Development

```sh
pnpm install
pnpm dev      # http://127.0.0.1:4321
pnpm build    # runs astro check && astro build -> dist/
pnpm preview  # preview built dist/ on http://127.0.0.1:4321
```

## Cloudflare Pages Deployment

- **Framework preset**: Astro
- **Build command**: `pnpm build`
- **Build output directory**: `dist`
- **Node version**: pinned to `22` via `.node-version` (`packageManager: pnpm@10.6.5`)
- Static headers (`public/_headers`), short redirects (`public/_redirects`), and plain-text plugin spec (`public/plugins-spec.txt`) are copied directly into `dist/`.
