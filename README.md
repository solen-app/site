# Solen Official Website (`solenapp.org` / `solen.sh`)

Static bilingual website for [Solen](https://github.com/solen-app/solen), built with Astro and designed for Cloudflare Pages.

## Local Development

```sh
pnpm install
pnpm dev      # http://127.0.0.1:4321
pnpm build    # runs astro check && astro build -> dist/
pnpm preview  # run built dist/ and the download function with Wrangler on port 4321
```

## Film and plugin examples

The homepage, guide and [Second Contact](https://solenapp.org/watch/second-contact/) use the same original film. The player offers an HLS master playlist and an MP4 so the desktop app can discover both sources from the page address. The English and Chinese pages use the same media in `public/sample/eclipse`.

To render the poster, MP4 and HLS renditions again, run `python3 scripts/render-eclipse.py OUTPUT_DIRECTORY` with NumPy, Pillow and FFmpeg installed. The site serves the checked-in assets directly.

To rebuild the developer guide’s example kit from the desktop SDK and official plugin source, run `python3 scripts/pack-plugin-example.py PATH_TO_SOLEN PATH_TO_PLUGINS`. The script selects the upstream revisions included in the archive.

## Cloudflare Pages Deployment

- **Pages project**: `solen-site` (`solenapp.org`, with `solen.sh` 301-redirected via Cloudflare Redirect Rules)
- **CI/CD**: `.github/workflows/deploy.yml` runs `pnpm build` (`astro check && astro build`) on every PR and deploys `dist/` to Cloudflare Pages on pushes to `main`.
- **Required GitHub Repository Secrets**:
  - `CLOUDFLARE_ACCOUNT_ID`
  - `CLOUDFLARE_API_TOKEN` (scoped solely to **Account → Cloudflare Pages → Edit**)
- Static headers (`public/_headers`), short redirects (`public/_redirects`), and plain-text plugin spec (`public/plugins-spec.txt`) are copied directly into `dist/`.

## Release downloads

The homepage and the platform page link to `/dl/macos`, `/dl/windows`, `/dl/windows-portable` and `/dl/linux`. The Pages Function streams the published installer from GitHub under the site origin and forwards byte ranges and validators. Only `/dl/*` uses Functions. GitHub hosts the signed release files.

CI reads the latest published release from `solen-app/solen`. It checks that all four packages, their `.minisig` files and `SHA256SUMS` are present, then records each package's size and SHA-256 digest from GitHub. The static pages and the Function use the same snapshot in `dist/release.json`. A daily workflow compares the published snapshot with the live site and deploys only on a change. A failed lookup or incomplete release fails the workflow.

Local builds use the checked-in release snapshot. Refresh it with:

```sh
gh api repos/solen-app/solen/releases/latest | node scripts/sync-release.mjs
```

Both `pnpm dev` and `pnpm preview` serve installers from the local preview origin. The latter runs the Cloudflare Pages runtime. Installer requests require network access to GitHub.
