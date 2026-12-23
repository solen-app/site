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

The homepage preview plays the eight-second MP4 at 2× speed. The opening poster matches frame one, and the end title follows the video clock. Replay fades from the final still. The screening page plays at normal speed and exposes both sources for the desktop tutorial.

The homepage, download and film sharing dialogs use the public URL for the selected language. They omit query parameters and fragments. The film link for testing downloads instead points to the current site origin, including local previews.

To render the poster, MP4 and HLS renditions again, run `python3 scripts/render-eclipse.py OUTPUT_DIRECTORY` with NumPy, Pillow and FFmpeg installed. The site serves the checked-in assets directly.

To rebuild the developer guide’s example kit from the desktop SDK and official plugin source, run `python3 scripts/pack-plugin-example.py PATH_TO_SOLEN PATH_TO_PLUGINS`. The script selects the upstream revisions included in the archive.

## Cloudflare Pages Deployment

- **Pages project**: `solen-site` (`solenapp.org`, with `solen.sh` 301-redirected via Cloudflare Redirect Rules)
- **CI/CD**: `.github/workflows/deploy.yml` runs `pnpm build` (`astro check && astro build`) on every PR and deploys `dist/` to Cloudflare Pages on pushes to `main`.
- **Required GitHub Repository Secrets**:
  - `CLOUDFLARE_ACCOUNT_ID`
  - `CLOUDFLARE_API_TOKEN` (scoped solely to **Account → Cloudflare Pages → Edit**)
- Static headers (`public/_headers`), short redirects (`public/_redirects`), and plain-text plugin spec (`public/plugins-spec.txt`) are copied directly into `dist/`.

## Release downloads & live update broadcast

The homepage and the platform page link to `/dl/macos`, `/dl/windows`, `/dl/windows-portable`, `/dl/linux` and their matching `.minisig` signatures (`/dl/<platform>.minisig` or `/dl/<asset>.minisig`). The Pages Function streams only whitelisted published release assets from GitHub under the site origin and forwards byte ranges and validators. `.minisig` signature downloads are excluded from installer download counters.

The standalone `solen-updates` Worker (`updates/wrangler.jsonc`, bound to `solenapp.org/updates/*`) uses a SQLite-backed Durable Object (`UpdatesHub`) with Cloudflare WebSocket Hibernation (`wss://solenapp.org/updates/live`) to broadcast verified desktop release snapshots with zero telemetry and zero idle duration charges. `POST /updates/publish` requires no static secret: it fetches `repos/solen-app/solen/releases/latest`, verifies all four `.minisig` signatures with WebCrypto `Ed25519` against the embedded `update.pub`, rejects downgrades, and broadcasts only higher verified releases. Deploy or update it with:

```sh
pnpm dlx wrangler@4.171.1 deploy --config updates/wrangler.jsonc
```

CI reads the latest published release from `solen-app/solen`. It checks that all four packages, their `.minisig` files and `SHA256SUMS` are present, then records each package's size and SHA-256 digest from GitHub. The static pages and the Function use the same snapshot in `dist/release.json`. A daily workflow compares the published snapshot with the live site and deploys only on a change. A failed lookup or incomplete release fails the workflow.

Local builds use the checked-in release snapshot. Refresh it with:

```sh
gh api repos/solen-app/solen/releases/latest | node scripts/sync-release.mjs
```

Both `pnpm dev` and `pnpm preview` serve installers from the local preview origin. The latter runs the Cloudflare Pages runtime. Installer requests require network access to GitHub.

## Private statistics

The production Pages Function adds one daily counter in the `METRICS` D1 binding after classifying the final installer response. A full 200 or a 206 starting at byte zero counts as a start. Other ranges, invalid ranges and upstream failures have separate counters. HEAD, explicit single-byte probes and 304 responses are excluded. Counters represent requests. They cannot establish completed transfers, installations or active users. An asynchronous write failure leaves the file stream intact and raises a Pages Function error. Check failed invocations before interpreting low counts. Do not retry ambiguous writes.

The `solen-stats` Worker is deployed separately from Pages. Its scheduled handler takes a daily snapshot of public GitHub installer counts at 00:17 Asia/Taipei and removes rows older than 13 months. The report compares the first and last observations in the selected period. GitHub also serves the website's upstream requests, so the two totals overlap. The Worker queries Cloudflare Web Analytics for the public hostname on demand. No browser identifiers or raw traffic records are written to D1.

### Deployment

1. Initialize the private database with `stats/schema.sql`. Bind it to production Pages and the Worker as `METRICS`. Once the counting deployment is live, run `INSERT INTO download_tracking (id, started_at) VALUES (1, CURRENT_TIMESTAMP) ON CONFLICT(id) DO NOTHING;` against that database. This distinguishes days with zero requests from days before collection.
2. Protect the entire statistics hostname with a self-hosted Cloudflare Access application, a single email allowlist and one-time PIN. Keep the default Worker and preview URLs disabled. The Worker also verifies the signed Access assertion on every path, including static assets.
3. Configure Worker secrets using Wrangler's interactive prompts or `secret bulk` via stdin. Set `ACCESS_ISSUER` to the HTTPS team origin, `ACCESS_AUD` to the Access application audience, `ANALYTICS_ACCOUNT` to the account ID and `ANALYTICS_READ` to a dedicated Account Analytics Read token for that account. Keep deployment credentials outside the Worker.
4. From the repository root, run `pnpm dlx wrangler@4.171.1 deploy --config stats/wrangler.jsonc` for Worker updates. Unauthenticated requests to both `/` and `/api/report?days=7` must redirect to Access. After login, verify the observation date and the 7-day and 30-day reports.
