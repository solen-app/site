import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { isInternalHost, normalizePluginsIndex, summarizeClaims } from '../scripts/sync-plugins-index.mjs';
import {
  buildDirectoryEntries,
  deriveCapabilitiesSummary,
  deriveSandboxAndPermissions,
  extractContractRoles,
  filterDirectoryEntries,
  isReleaseCompatibleWithHost,
  matchesPluginDomain,
  selectCompatibleRelease,
} from '../src/lib/plugins-directory.js';

const snapshotUrl = new URL('../src/data/plugins-index.json', import.meta.url);
const snapshot = JSON.parse(readFileSync(snapshotUrl, 'utf8'));

describe('index-v2.json normalization and security validation', () => {
  it('filters RFC 2606 .solen.invalid internal virtual domains and DRM refuse rules identically to desktop', () => {
    assert.equal(isInternalHost('gallery.solen.invalid'), true);
    assert.equal(isInternalHost('*.solen.invalid'), true);
    assert.equal(isInternalHost('SOLEN.INVALID.'), true);
    assert.equal(isInternalHost('commons.wikimedia.org'), false);
    assert.equal(isInternalHost('solen.invalid.example.org'), false);

    const summary = summarizeClaims(
      [
        { hosts: ['telegram.solen.invalid', 't.me', '*.t.me'] },
        { hosts: ['drm.example.com'], refuse: 'drm' },
        { any_host: true, pattern: '^https://vod\\.' },
      ],
      {
        claims: {
          version: 1,
          hosts: ['provides-only.example.org', 'gallery.solen.invalid'],
        },
      },
    );
    assert.equal(summary.anyHost, true);
    assert.equal(summary.hostCount, 3);
    assert.deepEqual(summary.hosts, ['t.me', '*.t.me', 'provides-only.example.org']);
    assert.deepEqual(summary.searchHosts, ['t.me', '*.t.me', 'provides-only.example.org']);

    // provides.claims with refuse: "drm" must be excluded from hostCount
    const refusedProvides = summarizeClaims([], {
      claims: { version: 1, hosts: ['drm-v3.example.org'], refuse: 'drm' },
    });
    assert.equal(refusedProvides.hostCount, 0);
  });

  it('rejects malformed index versions, untrusted package URLs, and invalid SHA-256 digests', () => {
    assert.throws(() => normalizePluginsIndex({ version: 1, repository: 'solen-app/plugins', generated_at: 1, plugins: [] }), /version 2/);
    assert.throws(() => normalizePluginsIndex({ version: 2, repository: 'evil/repo', generated_at: 1, plugins: [{}] }), /Expected repository/);

    const badPkg = {
      version: 2,
      repository: 'solen-app/plugins',
      generated_at: 1798213058,
      plugins: [
        {
          id: 'demo',
          name: 'Demo',
          description: 'Demo plugin',
          default_channel: 'stable',
          readme_url: 'https://raw.githubusercontent.com/solen-app/plugins/0123456789abcdef0123456789abcdef01234567/plugins/demo/README.md',
          channels: {
            stable: [
              {
                version: '0.1.0',
                commit: '0123456789abcdef0123456789abcdef01234567',
                url: 'https://evil.example.com/demo.zip',
                size: 100,
                sha256: 'a'.repeat(64),
                updated_at: 1798213058,
                protocol: 3,
                min_solen_version: '0.7.12',
                ops: ['resolve'],
                runtimes: ['python'],
                permissions: [],
              },
            ],
          },
        },
      ],
    };
    assert.throws(() => normalizePluginsIndex(badPkg), /Unexpected package URL/);
  });
});

describe('synced official plugins-index.json catalog mapping & multi-dimensional filtering', () => {
  const entries = buildDirectoryEntries(snapshot);
  const byId = new Map(entries.map((e) => [e.id, e]));

  it('contains all 6 official compliant plugins with complete trilingual metadata and SHA-256 digests', () => {
    const expectedIds = ['yt-dlp', 'telegram', 'github', 'huggingface', 'webdav', 'gallery'];
    assert.deepEqual(
      entries.map((e) => e.id),
      expectedIds,
    );

    for (const entry of entries) {
      for (const locale of ['en', 'zh-Hans', 'zh-Hant']) {
        assert.ok(entry.nameI18n[locale].length > 0, `${entry.id} missing nameI18n.${locale}`);
        assert.ok(entry.descriptionI18n[locale].length > 0, `${entry.id} missing descriptionI18n.${locale}`);
      }
      assert.ok(entry.allReleases.length >= 2, `${entry.id} should retain multi-host compatible releases`);
      for (const { release } of entry.allReleases) {
        assert.match(release.sha256, /^[0-9a-f]{64}$/);
        assert.match(release.commit, /^[0-9a-f]{40}$/);
        assert.ok(release.mirrorUrl.startsWith('https://solenapp.org/mirror/plugins/'));
        for (const host of release.hosts) {
          assert.equal(isInternalHost(host), false, `Internal host leaked: ${host}`);
        }
      }
    }
  });

  it('maps Protocol v3 provides contracts, OS sandbox badges, and permissions identically to desktop UI', () => {
    const telegram = byId.get('telegram');
    const github = byId.get('github');
    const gallery = byId.get('gallery');
    const ytdlp = byId.get('yt-dlp');
    assert.ok(telegram && github && gallery && ytdlp);

    assert.deepEqual(extractContractRoles(telegram.primaryRelease), ['storage', 'claims']);
    assert.equal(
      deriveCapabilitiesSummary(telegram.primaryRelease, 'zh'),
      '浏览 · 存储目录 · 网址解析 · 账号登录',
    );

    assert.deepEqual(extractContractRoles(github.primaryRelease), ['generic', 'claims']);
    assert.equal(
      deriveCapabilitiesSummary(github.primaryRelease, 'zh'),
      '浏览列表 · 统一搜索 · 网址解析 · 账号登录',
    );

    assert.deepEqual(extractContractRoles(gallery.primaryRelease), ['claims']);
    assert.equal(deriveCapabilitiesSummary(gallery.primaryRelease, 'en'), 'URL parsing');

    const tgSandbox = deriveSandboxAndPermissions(telegram.primaryRelease, 'zh');
    assert.equal(tgSandbox.sandboxed, true);
    assert.equal(tgSandbox.permissionsSummary, '无');
    assert.deepEqual(
      tgSandbox.osBadges.map((b) => b.label),
      ['macOS Seatbelt', 'Linux Landlock', 'Windows Low-IL Job'],
    );

    const ytSandbox = deriveSandboxAndPermissions(ytdlp.primaryRelease, 'zh');
    assert.equal(ytSandbox.sandboxed, false);
    assert.equal(ytSandbox.statusBadge, '未隔离 · 需读取浏览器登录信息');
    assert.equal(ytSandbox.permissionsSummary, '读取浏览器登录信息、匹配任意主机');
    assert.equal(ytdlp.primaryRelease.follow, 'yt-dlp');
  });

  it('selects accurate compatible package versions across 0.7.12, 0.7.2, 0.7.1, and 0.6.x hosts', () => {
    const telegram = byId.get('telegram');
    const github = byId.get('github');
    const ytdlp = byId.get('yt-dlp');
    assert.ok(telegram && github && ytdlp);

    // Solen 0.7.12+ picks Protocol v3 0.2.0
    const tg0712 = selectCompatibleRelease(telegram, '0.7.12');
    assert.equal(tg0712?.protocol, 3);
    assert.equal(tg0712?.minSolenVersion, '0.7.12');

    // Solen 0.7.2 falls back to retained Protocol v2 UI v2 release (0.1.x)
    const tg072 = selectCompatibleRelease(telegram, '0.7.2');
    assert.equal(tg072?.protocol, 2);
    assert.equal(tg072?.uiVersion, 2);
    assert.equal(tg072?.minSolenVersion, '0.7.2');

    const gh072 = selectCompatibleRelease(github, '0.7.2');
    assert.equal(gh072?.protocol, 2);
    assert.equal(gh072?.minSolenVersion, '0.7.2');

    // Solen 0.7.1 falls back to UI v1 where retained (telegram 0.1.0), and skips UI-v2-only github
    const tg071 = selectCompatibleRelease(telegram, '0.7.1');
    assert.equal(tg071?.uiVersion, 1);
    assert.equal(selectCompatibleRelease(github, '0.7.1'), null);

    // Solen 0.6.x legacy host matches only pure Protocol v1 legacy_compatible yt-dlp build
    const compat06 = filterDirectoryEntries(entries, { hostVersion: '0.6.1' });
    assert.deepEqual(
      compat06.map((r) => r.entry.id),
      ['yt-dlp'],
    );
    assert.equal(compat06[0].matchedRelease.minSolenVersion, null);
    assert.equal(compat06[0].matchedRelease.protocol, 1);

    // Future ops (e.g. video.detail) or higher contract version (version: 2) must be skipped by 0.7.12 selector
    assert.equal(
      isReleaseCompatibleWithHost(
        {
          protocol: 3,
          minSolenVersion: '0.7.12',
          uiVersion: null,
          ops: ['resolve', 'video.detail'],
          permissions: [],
          runtimes: ['python'],
          provides: { video: { version: 1, search: true, browse: true } },
        },
        '0.7.12',
      ),
      false,
    );
    assert.equal(
      isReleaseCompatibleWithHost(
        {
          protocol: 3,
          minSolenVersion: '0.7.12',
          uiVersion: null,
          ops: ['resolve', 'generic.list'],
          permissions: [],
          runtimes: ['python'],
          provides: { generic: { version: 2, hasSearch: false, lists: [] } },
        },
        '0.7.12',
      ),
      false,
    );
  });

  it('filters by contract role, sandbox permission level, trilingual keywords, and pasted target URLs', () => {
    assert.deepEqual(
      filterDirectoryEntries(entries, { capability: 'storage' }).map((r) => r.entry.id),
      ['telegram', 'webdav'],
    );
    assert.deepEqual(
      filterDirectoryEntries(entries, { capability: 'generic' }).map((r) => r.entry.id),
      ['github', 'huggingface'],
    );
    assert.deepEqual(
      filterDirectoryEntries(entries, { isolation: 'browser-cookies' }).map((r) => r.entry.id),
      ['yt-dlp'],
    );
    assert.equal(filterDirectoryEntries(entries, { isolation: 'sandboxed' }).length, 5);

    // Keyword search across Simplified, Traditional, English, and domain aliases
    assert.deepEqual(
      filterDirectoryEntries(entries, { query: 'GGUF 量化' }).map((r) => r.entry.id),
      ['huggingface'],
    );
    assert.deepEqual(
      filterDirectoryEntries(entries, { query: '圖文與播客' }).map((r) => r.entry.id),
      ['gallery'],
    );
    assert.deepEqual(
      filterDirectoryEntries(entries, { query: 'OpenList' }).map((r) => r.entry.id),
      ['webdav'],
    );

    // Pasted URL search resolves hostname against declared HostPatterns (preserving exact vs *. wildcard boundary)
    assert.equal(matchesPluginDomain('github.com', ['github.com', 'api.github.com']), true);
    assert.equal(matchesPluginDomain('gist.github.com', ['github.com', 'api.github.com']), false);
    assert.equal(matchesPluginDomain('www.youtube.com', ['*.youtube.com']), true);
    assert.equal(matchesPluginDomain('youtube.com', ['*.youtube.com']), false);

    assert.deepEqual(
      filterDirectoryEntries(entries, { query: 'https://huggingface.co/Qwen/Qwen3-8B-GGUF' }).map((r) => r.entry.id),
      ['huggingface'],
    );
    assert.deepEqual(
      filterDirectoryEntries(entries, { query: 'https://github.com/solen-app/solen/releases' }).map((r) => r.entry.id),
      ['github'],
    );
    assert.equal(
      filterDirectoryEntries(entries, { query: 'https://gist.github.com/user/12345' }).some((r) => r.entry.id === 'github'),
      false,
    );
    assert.deepEqual(
      filterDirectoryEntries(entries, { query: 'https://t.me/solen_app/42' }).map((r) => r.entry.id),
      ['yt-dlp', 'telegram'],
    );
    assert.deepEqual(
      filterDirectoryEntries(entries, { query: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }).map((r) => r.entry.id),
      ['yt-dlp'],
    );
  });
});

describe('trilingual portal routes, developer docs honesty, and built static output', () => {
  it('keeps trilingual route entrypoints and honest v0.7.12 Python SDK / v0.9.0 roadmap boundaries', () => {
    for (const rel of [
      '../src/pages/plugins.astro',
      '../src/pages/zh/plugins.astro',
      '../src/pages/zh-hant/plugins.astro',
      '../src/pages/plugins/develop.astro',
      '../src/pages/zh/plugins/develop.astro',
      '../src/pages/zh-hant/plugins/develop.astro',
    ]) {
      assert.equal(existsSync(new URL(rel, import.meta.url)), true, `Missing route: ${rel}`);
    }

    const devView = readFileSync(new URL('../src/views/PluginDevelopView.astro', import.meta.url), 'utf8');
    const plainSpec = readFileSync(new URL('../public/plugins-spec.txt', import.meta.url), 'utf8');

    // Must align with real solen_plugin.py Protocol v3 decorators and plugin_dev.py CLI
    for (const expectedToken of [
      'plugin_dev.py init',
      'plugin_dev.py dev',
      'plugin_dev.py preview',
      'plugin_dev.py pack',
      '@plugin.on_resolve_url',
      '@plugin.on_storage_roots',
      '@plugin.on_storage_list',
      '@plugin.on_storage_resolve',
      '@plugin.on_generic_search',
      '@plugin.on_generic_list',
      'cache://',
      'requirements.lock.json',
      'v0.9.0',
    ]) {
      assert.ok(devView.includes(expectedToken), `PluginDevelopView missing ${expectedToken}`);
      assert.ok(plainSpec.includes(expectedToken), `plugins-spec.txt missing ${expectedToken}`);
    }

    // Must NOT instruct developers to run npm/pnpm install @solen/plugin-sdk as an active command
    assert.doesNotMatch(devView, /(?:npm|pnpm|yarn)\s+(?:install|add)\s+@solen\/plugin-sdk/);
    assert.doesNotMatch(plainSpec, /(?:npm|pnpm|yarn)\s+(?:install|add)\s+@solen\/plugin-sdk/);

    // GenericItem.open download action example must include required "url" field
    assert.match(devView, /"kind":\s*"download"[\s\S]{0,120}"url":\s*"https:\/\//);
    assert.match(plainSpec, /\{"kind":\s*"download",\s*"url":\s*"https:\/\/\.\.\."/);
  });

  it('verifies generated HTML hreflang, escaped JSON payload, directory cards, and JSON snapshot when dist/ exists', () => {
    const distRoot = new URL('../dist/', import.meta.url);
    if (!existsSync(new URL('plugins/index.html', distRoot))) {
      return;
    }

    for (const htmlPath of [
      'plugins/index.html',
      'zh/plugins/index.html',
      'zh-hant/plugins/index.html',
      'plugins/develop/index.html',
      'zh/plugins/develop/index.html',
      'zh-hant/plugins/develop/index.html',
    ]) {
      const html = readFileSync(new URL(htmlPath, distRoot), 'utf8');
      assert.match(html, /hreflang="en"/, htmlPath);
      assert.match(html, /hreflang="zh-Hans"/, htmlPath);
      assert.match(html, /hreflang="zh-Hant"/, htmlPath);
    }

    const zhPluginsHtml = readFileSync(new URL('zh/plugins/index.html', distRoot), 'utf8');
    const payloadMatch = /<script[^>]*data-pd-payload[^>]*>([\s\S]*?)<\/script>/i.exec(zhPluginsHtml);
    assert.ok(payloadMatch, 'Missing data-pd-payload JSON script');
    assert.equal(payloadMatch[1].includes('<'), false, 'Inline JSON payload must escape all < characters');
    const parsedPayload = JSON.parse(payloadMatch[1]);
    assert.equal(parsedPayload.length, 6);

    for (const id of ['yt-dlp', 'telegram', 'github', 'huggingface', 'webdav', 'gallery']) {
      assert.ok(zhPluginsHtml.includes(`data-plugin-card="${id}"`), `Missing card ${id} in dist/zh/plugins`);
      assert.ok(zhPluginsHtml.includes(`solen://plugins?id=${id}`), `Missing solen:// deep link for ${id}`);
    }

    const builtSnapshot = JSON.parse(readFileSync(new URL('plugins-index.json', distRoot), 'utf8'));
    assert.equal(builtSnapshot.version, 2);
    assert.equal(builtSnapshot.plugins.length, 6);
  });
});
