import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { mirrorPluginAsset, resolveMirrorTarget } from '../delivery/plugin-mirror.js';

/**
 * 模拟 Cloudflare `caches.default`（仅接受 200 完整响应写入，支持 `Range` 查询自动切片返回 206）。
 */
function createMockEdgeCache() {
  /** @type {Map<string, { status: number; headers: Headers; body: Uint8Array }>} */
  const store = new Map();

  return {
    store,
    /** @param {Request} request */
    async match(request) {
      const entry = store.get(request.url);
      if (!entry) return undefined;
      const range = request.headers.get('range');
      if (range !== null) {
        const match = /^bytes=(\d+)-(\d*)$/i.exec(range);
        if (match) {
          const start = Number(match[1]);
          const end = match[2] === '' ? entry.body.byteLength - 1 : Math.min(Number(match[2]), entry.body.byteLength - 1);
          if (start >= entry.body.byteLength || start > end) {
            const headers = new Headers(entry.headers);
            headers.delete('content-length');
            headers.set('content-range', `bytes */${entry.body.byteLength}`);
            return new Response(null, { status: 416, headers });
          }
          const slice = entry.body.slice(start, end + 1);
          const headers = new Headers(entry.headers);
          headers.set('content-length', String(slice.byteLength));
          headers.set('content-range', `bytes ${start}-${end}/${entry.body.byteLength}`);
          return new Response(slice, { status: 206, headers });
        }
      }
      return new Response(entry.body.slice(), {
        status: entry.status,
        headers: new Headers(entry.headers),
      });
    },
    /**
     * @param {Request} request
     * @param {Response} response
     */
    async put(request, response) {
      if (response.status !== 200) {
        throw new TypeError(`Cache API cannot store ${response.status} responses`);
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      store.set(request.url, {
        status: response.status,
        headers: new Headers(response.headers),
        body: bytes,
      });
    },
  };
}

describe('resolveMirrorTarget whitelist and path boundary', () => {
  it('accepts official index aliases and canonical index paths', () => {
    const alias = resolveMirrorTarget('https://solenapp.org/mirror/plugins/index-v2.json');
    assert.equal(alias.ok, true);
    if (alias.ok) {
      assert.equal(alias.target.kind, 'index');
      assert.equal(alias.target.canonicalPath, '/mirror/plugins/index/index-v2.json');
      assert.equal(alias.target.source, 'https://github.com/solen-app/plugins/releases/download/index/index-v2.json');
    }

    const canonical = resolveMirrorTarget('https://solenapp.org/mirror/plugins/index/index.json');
    assert.equal(canonical.ok, true);
    if (canonical.ok) {
      assert.equal(canonical.target.canonicalPath, '/mirror/plugins/index/index.json');
      assert.equal(canonical.target.source, 'https://github.com/solen-app/plugins/releases/download/index/index.json');
    }

    const sig = resolveMirrorTarget('https://solenapp.org/mirror/plugins/index/index-v2.json.minisig');
    assert.equal(sig.ok, true);
    if (sig.ok) {
      assert.equal(sig.target.source, 'https://github.com/solen-app/plugins/releases/download/index/index-v2.json.minisig');
    }
  });

  it('accepts valid official plugin release packages including follow versions', () => {
    for (const tag of [
      'telegram-stable-0.1.3',
      'yt-dlp-nightly-1.0.0--2026.12.18.232715.dev0',
      'github-releases-stable-0.1.0',
      'huggingface-stable-0.1.0',
    ]) {
      const zipRes = resolveMirrorTarget(`https://solenapp.org/mirror/plugins/${tag}/${tag}.zip`);
      assert.equal(zipRes.ok, true, tag);
      if (zipRes.ok) {
        assert.equal(zipRes.target.kind, 'package');
        assert.equal(zipRes.target.source, `https://github.com/solen-app/plugins/releases/download/${tag}/${tag}.zip`);
      }
    }
  });

  it('rejects path traversal, percent-encoding, mismatched filenames, and query strings', () => {
    const blocked404 = [
      'https://solenapp.org/mirror/plugins/',
      'https://solenapp.org/mirror/plugins/..',
      'https://solenapp.org/mirror/plugins/foo/../index-v2.json',
      'https://solenapp.org/mirror/plugins/%2e%2e/index-v2.json',
      'https://solenapp.org/mirror/plugins/index-v2%2ejson',
      'https://solenapp.org/mirror/plugins//index-v2.json',
      'https://solenapp.org/mirror/plugins/index\\index-v2.json',
      'https://solenapp.org/mirror/plugins/telegram-stable-0.1.3/other-file.zip',
      'https://solenapp.org/mirror/plugins/telegram-stable-0.1.3/telegram-stable-0.1.3.exe',
      'https://solenapp.org/mirror/plugins/Uppercase-stable-0.1.0/Uppercase-stable-0.1.0.zip',
      'https://solenapp.org/mirror/plugins/index/other.json',
      'https://solenapp.org/mirror/plugins/a/b/c.zip',
    ];
    for (const url of blocked404) {
      const res = resolveMirrorTarget(url);
      assert.equal(res.ok, false, `Expected ${url} to be rejected`);
      if (!res.ok) assert.equal(res.status, 404, url);
    }

    const queryRes = resolveMirrorTarget('https://solenapp.org/mirror/plugins/index-v2.json?bust=1');
    assert.equal(queryRes.ok, false);
    if (!queryRes.ok) assert.equal(queryRes.status, 400);
  });
});

describe('mirrorPluginAsset HTTP, edge cache, Range, and redirect SSRF guards', () => {
  it('rejects non-GET/HEAD methods with 405', async () => {
    const res = await mirrorPluginAsset(
      new Request('https://solenapp.org/mirror/plugins/index-v2.json', { method: 'POST' }),
    );
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'GET, HEAD');
    assert.equal(res.headers.get('cache-control'), 'no-store');
  });

  it('follows single allowed GitHub asset redirect, caches 200 response, and shares cache across index alias', async () => {
    const cache = createMockEdgeCache();
    /** @type {Promise<unknown>[]} */
    const pending = [];
    let upstreamCalls = 0;
    const payload = new TextEncoder().encode('{"version":2,"repository":"solen-app/plugins","plugins":[]}');

    /** @type {typeof fetch} */
    const fakeFetch = async (input, init) => {
      upstreamCalls += 1;
      const url = String(input);
      assert.equal(init?.redirect, 'manual');
      if (url === 'https://github.com/solen-app/plugins/releases/download/index/index-v2.json') {
        return new Response(null, {
          status: 302,
          headers: {
            location: 'https://release-assets.githubusercontent.com/github-production-release-asset/1/asset?sig=abc',
          },
        });
      }
      if (url.startsWith('https://release-assets.githubusercontent.com/')) {
        return new Response(payload, {
          status: 200,
          headers: {
            'content-type': 'application/octet-stream',
            'content-length': String(payload.byteLength),
            etag: '"etag-index-v2"',
          },
        });
      }
      throw new Error(`Unexpected upstream URL: ${url}`);
    };

    // 1. 首次经快捷路径请求：MISS -> 跟随白名单 302 -> 写入缓存
    const first = await mirrorPluginAsset(
      new Request('https://solenapp.org/mirror/plugins/index-v2.json'),
      { fetchImpl: fakeFetch, cache, waitUntil: (p) => pending.push(p) },
    );
    await Promise.all(pending);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('x-solen-cache'), 'MISS');
    assert.equal(first.headers.get('content-type'), 'application/json; charset=utf-8');
    assert.match(first.headers.get('cache-control') ?? '', /s-maxage=300/);
    assert.deepEqual(new Uint8Array(await first.arrayBuffer()), payload);
    assert.equal(upstreamCalls, 2);

    // 2. 第二次经 1:1 映射路径请求：直接命中同一缓存条目（零上游请求）
    const second = await mirrorPluginAsset(
      new Request('https://solenapp.org/mirror/plugins/index/index-v2.json'),
      { fetchImpl: fakeFetch, cache },
    );
    assert.equal(second.status, 200);
    assert.equal(second.headers.get('x-solen-cache'), 'HIT');
    assert.deepEqual(new Uint8Array(await second.arrayBuffer()), payload);
    assert.equal(upstreamCalls, 2);

    // 3. 条件请求 If-None-Match 命中返回 304，HEAD 请求命中返回空体 + Content-Length
    const notMod = await mirrorPluginAsset(
      new Request('https://solenapp.org/mirror/plugins/index-v2.json', {
        headers: { 'If-None-Match': '"etag-index-v2"' },
      }),
      { fetchImpl: fakeFetch, cache },
    );
    assert.equal(notMod.status, 304);

    const headHit = await mirrorPluginAsset(
      new Request('https://solenapp.org/mirror/plugins/index-v2.json', { method: 'HEAD' }),
      { fetchImpl: fakeFetch, cache },
    );
    assert.equal(headHit.status, 200);
    assert.equal(headHit.headers.get('content-length'), String(payload.byteLength));
    assert.equal((await headHit.arrayBuffer()).byteLength, 0);
    assert.equal(upstreamCalls, 2);
  });

  it('serves Range slices from edge cache and sets immutable TTL on versioned plugin packages', async () => {
    const cache = createMockEdgeCache();
    /** @type {Promise<unknown>[]} */
    const pending = [];
    const zipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x10, 0x20, 0x30, 0x40, 0x50, 0x60]);

    /** @type {typeof fetch} */
    const fakeFetch = async (input) => {
      const url = String(input);
      if (url.startsWith('https://github.com/')) {
        return new Response(null, {
          status: 302,
          headers: { location: 'https://objects.githubusercontent.com/pkg.zip' },
        });
      }
      return new Response(zipBytes, {
        status: 200,
        headers: {
          'content-type': 'application/octet-stream',
          'content-length': String(zipBytes.byteLength),
          etag: '"zip-v1"',
        },
      });
    };

    const pkgUrl = 'https://solenapp.org/mirror/plugins/telegram-stable-0.1.3/telegram-stable-0.1.3.zip';
    const full = await mirrorPluginAsset(new Request(pkgUrl), {
      fetchImpl: fakeFetch,
      cache,
      waitUntil: (p) => pending.push(p),
    });
    await Promise.all(pending);
    assert.equal(full.status, 200);
    assert.match(full.headers.get('cache-control') ?? '', /immutable/);
    assert.equal(full.headers.get('content-type'), 'application/zip');
    assert.equal(full.headers.get('content-disposition'), 'attachment; filename="telegram-stable-0.1.3.zip"');

    // 从缓存直接切片 Range bytes=2-5
    const ranged = await mirrorPluginAsset(
      new Request(pkgUrl, { headers: { Range: 'bytes=2-5', 'If-Range': '"zip-v1"' } }),
      { fetchImpl: fakeFetch, cache },
    );
    assert.equal(ranged.status, 206);
    assert.equal(ranged.headers.get('x-solen-cache'), 'HIT');
    assert.equal(ranged.headers.get('content-range'), 'bytes 2-5/10');
    assert.deepEqual(new Uint8Array(await ranged.arrayBuffer()), zipBytes.slice(2, 6));
  });

  it('blocks untrusted redirect hosts and refuses to cache HTML error responses', async () => {
    const cache = createMockEdgeCache();

    // 1. 恶意重定向到非白名单主机 -> 502 Bad Gateway
    const evilRedirect = await mirrorPluginAsset(
      new Request('https://solenapp.org/mirror/plugins/index-v2.json'),
      {
        cache,
        fetchImpl: async () =>
          new Response(null, {
            status: 302,
            headers: { location: 'https://evil.example.com/payload.json' },
          }),
      },
    );
    assert.equal(evilRedirect.status, 502);
    assert.equal(evilRedirect.headers.get('cache-control'), 'no-store');
    assert.equal(cache.store.size, 0);

    // 2. 上游返回 200 text/html 维护页 -> 502 且绝不入缓存，索引 502 仍带 CORS 头
    const htmlError = await mirrorPluginAsset(
      new Request('https://solenapp.org/mirror/plugins/index-v2.json'),
      {
        cache,
        fetchImpl: async () =>
          new Response('<html>maintenance</html>', {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8', 'content-length': '24' },
          }),
      },
    );
    assert.equal(htmlError.status, 502);
    assert.equal(htmlError.headers.get('access-control-allow-origin'), '*');
    assert.equal(cache.store.size, 0);

    // 3. 上游异常返回 Content-Length: 0 的 200 -> 502 且绝不写入 immutable 缓存
    const emptyPkg = await mirrorPluginAsset(
      new Request('https://solenapp.org/mirror/plugins/telegram-stable-0.1.3/telegram-stable-0.1.3.zip'),
      {
        cache,
        fetchImpl: async () =>
          new Response('', {
            status: 200,
            headers: { 'content-type': 'application/zip', 'content-length': '0' },
          }),
      },
    );
    assert.equal(emptyPkg.status, 502);
    assert.equal(cache.store.size, 0);
  });

  it('enforces RFC 9110 conditional precedence over Range, sanitizes 304 Content-Length, and marks 416 no-store', async () => {
    const cache = createMockEdgeCache();
    const body = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const lastModified = 'Sun, 20 Dec 2026 10:00:00 GMT';
    const pkgUrl = 'https://solenapp.org/mirror/plugins/telegram-stable-0.1.3/telegram-stable-0.1.3.zip';

    // MISS 304 带上游 Content-Length: 0 时不透传 0
    const miss304 = await mirrorPluginAsset(
      new Request('https://solenapp.org/mirror/plugins/index-v2.json', {
        headers: { 'If-None-Match': '"v2"' },
      }),
      {
        cache,
        fetchImpl: async () =>
          new Response(null, {
            status: 304,
            headers: { etag: '"v2"', 'content-length': '0' },
          }),
      },
    );
    assert.equal(miss304.status, 304);
    assert.equal(miss304.headers.get('content-length'), null);

    // 预热包缓存
    const warm = await mirrorPluginAsset(new Request(pkgUrl), {
      cache,
      fetchImpl: async () =>
        new Response(body, {
          status: 200,
          headers: {
            'content-type': 'application/octet-stream',
            'content-length': String(body.byteLength),
            etag: '"pkg-etag"',
            'last-modified': lastModified,
          },
        }),
    });
    assert.equal(warm.status, 200);

    // HIT 时同时携带匹配 If-None-Match 与 Range -> 必须优先返回 304 而非 206
    const condRange = await mirrorPluginAsset(
      new Request(pkgUrl, {
        headers: { 'If-None-Match': '"pkg-etag"', Range: 'bytes=0-3' },
      }),
      { cache, fetchImpl: async () => { throw new Error('should not fetch upstream'); } },
    );
    assert.equal(condRange.status, 304);
    assert.equal(condRange.headers.get('content-length'), null);

    // HIT 时仅携带 If-Modified-Since -> 返回 304
    const imsHit = await mirrorPluginAsset(
      new Request(pkgUrl, {
        headers: { 'If-Modified-Since': lastModified },
      }),
      { cache, fetchImpl: async () => { throw new Error('should not fetch upstream'); } },
    );
    assert.equal(imsHit.status, 304);

    // HIT 时越界 Range -> 416 必须为 Cache-Control: no-store 且无 Content-Disposition
    const hit416 = await mirrorPluginAsset(
      new Request(pkgUrl, { headers: { Range: 'bytes=999-' } }),
      { cache, fetchImpl: async () => { throw new Error('should not fetch upstream'); } },
    );
    assert.equal(hit416.status, 416);
    assert.equal(hit416.headers.get('cache-control'), 'no-store');
    assert.equal(hit416.headers.get('content-disposition'), null);
    assert.equal(hit416.headers.get('content-length'), null);
  });
});

describe('Firefox signed .xpi and updates.json static hosting config', () => {
  it('declares Mozilla Update Manifest for browser-extension@solenapp.org and x-xpinstall MIME headers', () => {
    const updates = JSON.parse(readFileSync(new URL('../public/extensions/updates.json', import.meta.url), 'utf8'));
    assert.ok(updates.addons && typeof updates.addons === 'object');
    const addonEntry = updates.addons['browser-extension@solenapp.org'];
    assert.ok(addonEntry && Array.isArray(addonEntry.updates));

    for (const item of addonEntry.updates) {
      assert.match(item.version, /^\d+\.\d+\.\d+$/);
      const expectedFile = `solen-extension-firefox-${item.version}.xpi`;
      assert.equal(item.update_link, `https://solenapp.org/extensions/${expectedFile}`);
      const xpiBytes = readFileSync(new URL(`../public/extensions/${expectedFile}`, import.meta.url));
      const actualHash = `sha256:${createHash('sha256').update(xpiBytes).digest('hex')}`;
      assert.equal(item.update_hash, actualHash);
      assert.ok(typeof item.applications?.gecko?.strict_min_version === 'string' && item.applications.gecko.strict_min_version.length > 0);
    }

    const headersText = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
    assert.match(headersText, /\/extensions\/\*\.xpi[\s\S]*Content-Type:\s*application\/x-xpinstall/);
    assert.match(headersText, /\/extensions\/updates\.json[\s\S]*Cache-Control:\s*no-cache/);
  });
});
