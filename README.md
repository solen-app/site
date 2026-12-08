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

- **Pages project**: `solen-site` (`solenapp.org`, with `solen.sh` 301-redirected via Cloudflare Redirect Rules)
- **CI/CD**: `.github/workflows/deploy.yml` runs `pnpm build` (`astro check && astro build`) on every PR and deploys `dist/` to Cloudflare Pages on pushes to `main`.
- **Required GitHub Repository Secrets**:
  - `CLOUDFLARE_ACCOUNT_ID`
  - `CLOUDFLARE_API_TOKEN` (scoped solely to **Account → Cloudflare Pages → Edit**)
- Static headers (`public/_headers`), short redirects (`public/_redirects`), and plain-text plugin spec (`public/plugins-spec.txt`) are copied directly into `dist/`.
