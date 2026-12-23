import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import {
  UPDATE_PUBLIC_KEY,
  compareSemver,
  fetchAndVerifyLatestRelease,
  parseReleaseMetadata,
  verifyMinisignTrustedComment,
} from '../updates/verify.js';
import { UpdatesHubLogic, computeSnapshotEtag, formatReleaseFrame } from '../updates/hub.js';

// 来自 solen-app/solen v0.7.9 真实发布的 Solen_0.7.9_aarch64.dmg.minisig
const REAL_V079_MACOS_MINISIG = [
  'untrusted comment: solen 0.7.9',
  'RUQgA0er9BRPhegFIm0J+vrmkf25YtPVP4mGap4SGFtnUiKagI9AnJESYej0VLKgkfFHdP66bdfmUktfeHDp1/+LyOFZ6DD7Vgs=',
  'trusted comment: solen 0.7.9 Solen_0.7.9_aarch64.dmg',
  'PlwMUt5Hu6HnjiomyrmfGB6iRANlSZ6n+tW8+Rv0o7/GRR8GkjUqn13CDGl+nrixkMP/TG/Ozm4YpAMtP4MAAw==',
].join('\n');

/**
 * 动态生成临时 Ed25519 密钥对并签发合法 minisign 签名（含公钥 base64 与 4 行签名文本），用于多版本端到端测试。
 */
async function createTestSigner() {
  const keyPair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', keyPair.publicKey));
  const keyId = Uint8Array.from([0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88]);
  const pubBlock = new Uint8Array(42);
  pubBlock[0] = 0x45; // 'E'
  pubBlock[1] = 0x64; // 'd'
  pubBlock.set(keyId, 2);
  pubBlock.set(rawPub, 10);
  const publicKeyBase64 = Buffer.from(pubBlock).toString('base64');

  /**
   * @param {string} version
   * @param {string} filename
   */
  async function signAsset(version, filename) {
    const trustedComment = `solen ${version} ${filename}`;
    const fakeSig = new Uint8Array(64);
    fakeSig.fill(0x42);
    const sigBlock = new Uint8Array(74);
    sigBlock[0] = 0x45; // 'E'
    sigBlock[1] = 0x44; // 'D'
    sigBlock.set(keyId, 2);
    sigBlock.set(fakeSig, 10);

    const commentBytes = new TextEncoder().encode(trustedComment);
    const payload = new Uint8Array(64 + commentBytes.length);
    payload.set(fakeSig, 0);
    payload.set(commentBytes, 64);
    const globalSig = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, keyPair.privateKey, payload));

    return [
      `untrusted comment: solen ${version}`,
      Buffer.from(sigBlock).toString('base64'),
      `trusted comment: ${trustedComment}`,
      Buffer.from(globalSig).toString('base64'),
      '',
    ].join('\n');
  }

  return { publicKeyBase64, signAsset };
}

/**
 * 构造符合 GitHub `releases/latest` 结构的完整发布响应与对应 `.minisig` 映射（含真实 SHA-256 摘要）。
 *
 * @param {string} version
 * @param {(version: string, name: string) => Promise<string>} signAsset
 * @param {{ saltHex?: string }} [opts]
 */
async function buildMockGithubRelease(version, signAsset, opts = {}) {
  const tag = `v${version}`;
  const prefix = `https://github.com/solen-app/solen/releases/download/${tag}/`;
  const names = [
    `Solen_${version}_aarch64.dmg`,
    `solen_${version}_x64-setup.exe`,
    `solen_${version}_x64.zip`,
    `solen_${version}_amd64.deb`,
  ];

  /** @type {Map<string, string>} */
  const sigTexts = new Map();
  const assets = [];
  let idx = 1;
  for (const name of names) {
    const sigName = `${name}.minisig`;
    const sigText = await signAsset(version, name);
    const sigBytes = Buffer.from(sigText, 'utf8');
    const sigSha256 = createHash('sha256').update(sigBytes).digest('hex');
    sigTexts.set(prefix + sigName, sigText);
    const hex = ((opts.saltHex ?? String(idx)) + String(idx).repeat(64)).slice(0, 64);
    idx += 1;
    assets.push({
      name,
      state: 'uploaded',
      size: 10_000_000 + idx,
      digest: `sha256:${hex}`,
      browser_download_url: prefix + name,
    });
    assets.push({
      name: sigName,
      state: 'uploaded',
      size: sigBytes.byteLength,
      digest: `sha256:${sigSha256}`,
      browser_download_url: prefix + sigName,
    });
  }
  assets.push({
    name: 'SHA256SUMS',
    state: 'uploaded',
    size: 356,
    digest: `sha256:${'f'.repeat(64)}`,
    browser_download_url: `${prefix}SHA256SUMS`,
  });

  return {
    release: {
      tag_name: tag,
      draft: false,
      prerelease: false,
      published_at: '2026-12-23T08:00:00Z',
      assets,
    },
    sigTexts,
  };
}

/** 模拟 Cloudflare DO SQLite + WebSocket Hibernation 运行环境 */
function createMockDurableObjectCtx() {
  /** @type {{ version: string; snapshot_json: string; updated_at: string } | null} */
  let releaseRow = null;
  /** @type {{ last_attempt_ms: number; last_success_ms: number; github_etag: string | null } | null} */
  let syncRow = null;
  /** @type {Set<any>} */
  const sockets = new Set();

  const ctx = {
    storage: {
      sql: {
        /** @param {string} sql @param {...unknown} params */
        exec(sql, ...params) {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          if (normalized.startsWith('CREATE TABLE') || normalized.startsWith('ALTER TABLE')) {
            return { toArray: () => [] };
          }
          if (normalized.startsWith('PRAGMA table_info(sync_meta)')) {
            return {
              toArray: () => [
                { name: 'id' },
                { name: 'last_attempt_ms' },
                { name: 'last_success_ms' },
                { name: 'github_etag' },
              ],
            };
          }
          if (normalized.startsWith('SELECT version, snapshot_json FROM release_state')) {
            return { toArray: () => (releaseRow ? [releaseRow] : []) };
          }
          if (normalized.startsWith('SELECT last_attempt_ms, last_success_ms, github_etag FROM sync_meta')) {
            return { toArray: () => (syncRow ? [syncRow] : []) };
          }
          if (normalized.startsWith('INSERT INTO release_state')) {
            releaseRow = {
              version: String(params[0]),
              snapshot_json: String(params[1]),
              updated_at: String(params[2]),
            };
            return { toArray: () => [] };
          }
          if (normalized.startsWith('INSERT INTO sync_meta')) {
            syncRow = {
              last_attempt_ms: Number(params[0]),
              last_success_ms: Number(params[1]),
              github_etag: params[2] == null ? null : String(params[2]),
            };
            return { toArray: () => [] };
          }
          throw new Error(`Unhandled SQL in mock: ${normalized}`);
        },
      },
    },
    /** @param {any} ws */
    acceptWebSocket(ws) {
      sockets.add(ws);
    },
    getWebSockets() {
      return [...sockets];
    },
  };

  function createWebSocketPair() {
    /** @type {string[]} */
    const received = [];
    /** @type {Array<{ code?: number; reason?: string }>} */
    const closeCalls = [];
    let isClosed = false;
    const server = {
      received,
      closeCalls,
      get closed() {
        return closeCalls.at(-1) ?? null;
      },
      /** @param {string} msg */
      send(msg) {
        if (isClosed) throw new Error('Socket closed');
        received.push(msg);
      },
      /** @param {number} [code] @param {string} [reason] */
      close(code, reason) {
        // 模拟 Cloudflare workerd 对保留关闭码的严格校验
        if (code !== undefined && code !== 1000 && (code < 3000 || code > 4999)) {
          if (code === 1005 || code === 1006 || code === 1015 || code === 1004) {
            throw new DOMException(`Invalid close code: ${code}`, 'InvalidAccessError');
          }
        }
        isClosed = true;
        closeCalls.push({ code, reason });
        sockets.delete(server);
      },
    };
    const client = { server };
    return [client, server];
  }

  return { ctx, createWebSocketPair };
}

describe('minisign Ed25519 verification with real Solen update.pub', () => {
  it('verifies real v0.7.9 Solen_0.7.9_aarch64.dmg.minisig and rejects any tampering', async () => {
    const valid = await verifyMinisignTrustedComment(
      REAL_V079_MACOS_MINISIG,
      'solen 0.7.9 Solen_0.7.9_aarch64.dmg',
      UPDATE_PUBLIC_KEY,
    );
    assert.equal(valid, true);

    assert.equal(
      await verifyMinisignTrustedComment(
        REAL_V079_MACOS_MINISIG,
        'solen 0.7.9 solen_0.7.9_x64-setup.exe',
        UPDATE_PUBLIC_KEY,
      ),
      false,
    );

    assert.equal(
      await verifyMinisignTrustedComment(
        REAL_V079_MACOS_MINISIG,
        'solen 0.7.10 Solen_0.7.9_aarch64.dmg',
        UPDATE_PUBLIC_KEY,
      ),
      false,
    );

    const lines = REAL_V079_MACOS_MINISIG.split('\n');
    const flipped = (lines[3][0] === 'P' ? 'Q' : 'P') + lines[3].slice(1);
    const tamperedSig = [lines[0], lines[1], lines[2], flipped].join('\n');
    assert.equal(
      await verifyMinisignTrustedComment(
        tamperedSig,
        'solen 0.7.9 Solen_0.7.9_aarch64.dmg',
        UPDATE_PUBLIC_KEY,
      ),
      false,
    );

    const other = await createTestSigner();
    assert.equal(
      await verifyMinisignTrustedComment(
        REAL_V079_MACOS_MINISIG,
        'solen 0.7.9 Solen_0.7.9_aarch64.dmg',
        other.publicKeyBase64,
      ),
      false,
    );
  });

  it('compares semver strictly by numeric components', () => {
    assert.equal(compareSemver('0.7.9', '0.7.10'), -1);
    assert.equal(compareSemver('0.7.10', '0.7.10'), 0);
    assert.equal(compareSemver('0.8.0', '0.7.99'), 1);
    assert.throws(() => compareSemver('0.7.9-rc1', '0.7.9'));
  });
});

describe('fetchAndVerifyLatestRelease & UpdatesHubLogic hibernation broadcast', () => {
  it('rejects untrusted redirects, oversized signature streams, and SHA-256 mismatches', async () => {
    const signer = await createTestSigner();
    const { release, sigTexts } = await buildMockGithubRelease('0.7.9', signer.signAsset);

    // 1. 恶意重定向到非白名单主机必须拒绝
    await assert.rejects(
      () =>
        fetchAndVerifyLatestRelease({
          publicKeyBase64: signer.publicKeyBase64,
          fetchImpl: async (input) => {
            const url = String(input);
            if (url.endsWith('/releases/latest')) return Response.json(release);
            return new Response(null, {
              status: 302,
              headers: { location: 'https://evil.example.com/fake.minisig' },
            });
          },
        }),
      /Blocked untrusted redirect host/,
    );

    // 2. 上游流式返回超 4096 字节的签名必须立即截断报错
    await assert.rejects(
      () =>
        fetchAndVerifyLatestRelease({
          publicKeyBase64: signer.publicKeyBase64,
          fetchImpl: async (input) => {
            const url = String(input);
            if (url.endsWith('/releases/latest')) return Response.json(release);
            return new Response('x'.repeat(8192), { status: 200 });
          },
        }),
      /exceeds 4096 byte limit/,
    );

    // 3. 签名长度相同但 SHA-256 摘要不符必须拒绝
    const firstKey = [...sigTexts.keys()][0];
    const brokenTexts = new Map(sigTexts);
    const orig = brokenTexts.get(firstKey) ?? '';
    brokenTexts.set(firstKey, orig.replace('untrusted comment: solen 0.7.9', 'untrusted comment: solen 0.7.8'));

    await assert.rejects(
      () =>
        fetchAndVerifyLatestRelease({
          publicKeyBase64: signer.publicKeyBase64,
          fetchImpl: async (input) => {
            const url = String(input);
            if (url.endsWith('/releases/latest')) return Response.json(release);
            return new Response(brokenTexts.get(url) ?? '', { status: 200 });
          },
        }),
      /Signature SHA-256 mismatch/,
    );
  });

  it('coalesces concurrent cold-start requests via single-flight without 503 or dropped initial frames', async () => {
    const signer = await createTestSigner();
    const mock = await buildMockGithubRelease('0.7.9', signer.signAsset);
    let githubCalls = 0;

    /** @type {typeof fetch} */
    const slowFetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/releases/latest')) {
        githubCalls += 1;
        await new Promise((r) => setTimeout(r, 30));
        return Response.json(mock.release, { headers: { ETag: '"gh-v079"' } });
      }
      return new Response(mock.sigTexts.get(url) ?? '', { status: 200 });
    };

    const { ctx, createWebSocketPair } = createMockDurableObjectCtx();
    const hub = new UpdatesHubLogic(ctx, {}, {
      fetchImpl: slowFetch,
      createWebSocketPair,
      publicKeyBase64: signer.publicKeyBase64,
    });

    // 并发触发 2 个 WS 握手与 1 个 /updates/latest 请求
    const [ws1Res, ws2Res, latestRes] = await Promise.all([
      hub.fetch(new Request('https://solenapp.org/updates/live', { headers: { Upgrade: 'websocket' } })),
      hub.fetch(new Request('https://solenapp.org/updates/live', { headers: { Upgrade: 'websocket' } })),
      hub.fetch(new Request('https://solenapp.org/updates/latest')),
    ]);

    assert.equal(githubCalls, 1);
    assert.equal(ws1Res.status, 101);
    assert.equal(ws2Res.status, 101);
    assert.equal(latestRes.status, 200);
    assert.equal(JSON.parse(/** @type {any} */ (ws1Res).webSocket.server.received[0]).version, '0.7.9');
    assert.equal(JSON.parse(/** @type {any} */ (ws2Res).webSocket.server.received[0]).version, '0.7.9');
    assert.equal((await latestRes.json()).version, '0.7.9');
  });

  it('enforces monotonic upgrades, rejects same-version drift and downgrades, uses GitHub ETag 304, and handles reserved close codes', async () => {
    const signer = await createTestSigner();
    let currentMock = await buildMockGithubRelease('0.7.9', signer.signAsset);
    let currentGithubEtag = '"gh-079"';
    let githubApiCalls = 0;
    let lastIfNoneMatch = null;
    let clockMs = 1_700_000_000_000;

    /** @type {typeof fetch} */
    const fakeFetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/releases/latest')) {
        githubApiCalls += 1;
        const headers = new Headers(init?.headers);
        lastIfNoneMatch = headers.get('if-none-match');
        if (lastIfNoneMatch === currentGithubEtag) {
          return new Response(null, { status: 304, headers: { ETag: currentGithubEtag } });
        }
        return Response.json(currentMock.release, { headers: { ETag: currentGithubEtag } });
      }
      if (url.startsWith('https://github.com/solen-app/solen/releases/download/')) {
        return new Response(null, {
          status: 302,
          headers: {
            location: `https://release-assets.githubusercontent.com/asset?src=${encodeURIComponent(url)}`,
          },
        });
      }
      if (url.startsWith('https://release-assets.githubusercontent.com/asset?src=')) {
        const src = decodeURIComponent(url.split('?src=')[1]);
        const text = currentMock.sigTexts.get(src);
        if (!text) return new Response('not found', { status: 404 });
        return new Response(text, { status: 200 });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    };

    const { ctx, createWebSocketPair } = createMockDurableObjectCtx();
    const hub = new UpdatesHubLogic(ctx, {}, {
      fetchImpl: fakeFetch,
      now: () => clockMs,
      createWebSocketPair,
      publicKeyBase64: signer.publicKeyBase64,
    });

    // 1. 冷启动首个 WebSocket 连接：自动校验并下发 v0.7.9 首帧
    const ws1Res = await hub.fetch(
      new Request('https://solenapp.org/updates/live', { headers: { Upgrade: 'websocket' } }),
    );
    assert.equal(ws1Res.status, 101);
    const ws1 = /** @type {any} */ (ws1Res).webSocket.server;
    assert.equal(JSON.parse(ws1.received[0]).version, '0.7.9');
    assert.equal(githubApiCalls, 1);

    // 2. 匿名自报假 expected_version: "999.0.0" 在 30s 冷却期内依然被 429 拦截（不能缩减冷却）
    clockMs += 10_000;
    const spoofed = await hub.fetch(
      new Request('https://solenapp.org/updates/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expected_version: '999.0.0' }),
      }),
    );
    assert.equal(spoofed.status, 429);
    assert.equal(githubApiCalls, 1);

    // 3. 30s 后再次触发无变更发布：向上游发送 If-None-Match 命中 304 -> 返回 unchanged
    clockMs += 25_000;
    const etagHit = await hub.fetch(
      new Request('https://solenapp.org/updates/publish', { method: 'POST' }),
    );
    assert.equal(etagHit.status, 200);
    assert.equal(lastIfNoneMatch, '"gh-079"');
    assert.deepEqual(await etagHit.json(), { status: 'unchanged', version: '0.7.9', notified: 0 });
    assert.equal(ws1.received.length, 1);

    // 4. 同版本内容漂移（保留合法 .minisig 但安装包 sha256 改变）-> 必须返回 409 且绝不覆盖/广播
    currentMock = await buildMockGithubRelease('0.7.9', signer.signAsset, { saltHex: 'deadbeef' });
    currentGithubEtag = '"gh-079-tampered"';
    clockMs += 31_000;
    const drift = await hub.fetch(
      new Request('https://solenapp.org/updates/publish', { method: 'POST' }),
    );
    assert.equal(drift.status, 409);
    assert.equal((await drift.json()).status, 'snapshot_conflict');
    assert.equal(ws1.received.length, 1);

    // 5. 发布真正更高版本 v0.7.10 -> 验签成功、落库并广播给 ws1
    currentMock = await buildMockGithubRelease('0.7.10', signer.signAsset);
    currentGithubEtag = '"gh-0710"';
    clockMs += 31_000;
    const pubRes = await hub.fetch(
      new Request('https://solenapp.org/updates/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expected_version: '0.7.10' }),
      }),
    );
    assert.equal(pubRes.status, 200);
    assert.deepEqual(await pubRes.json(), { status: 'published', version: '0.7.10', notified: 1 });
    assert.equal(ws1.received.length, 2);
    assert.equal(JSON.parse(ws1.received[1]).version, '0.7.10');

    // 6. 上游若回退旧版 v0.7.9 -> 409 downgrade_rejected
    currentMock = await buildMockGithubRelease('0.7.9', signer.signAsset);
    currentGithubEtag = '"gh-079-rollback"';
    clockMs += 31_000;
    const downgrade = await hub.fetch(
      new Request('https://solenapp.org/updates/publish', { method: 'POST' }),
    );
    assert.equal(downgrade.status, 409);

    // 7. 超大 POST body 返回 413
    const huge = await hub.fetch(
      new Request('https://solenapp.org/updates/publish', {
        method: 'POST',
        body: 'x'.repeat(2048),
      }),
    );
    assert.equal(huge.status, 413);

    // 8. webSocketClose 妥善处理 1005（改调无参 close）与 1006（不回写）
    const [, wsClose1006] = createWebSocketPair();
    ctx.acceptWebSocket(wsClose1006);
    hub.webSocketClose(wsClose1006, 1006, '');
    assert.equal(wsClose1006.closeCalls.length, 0);

    const [, wsClose1005] = createWebSocketPair();
    ctx.acceptWebSocket(wsClose1005);
    hub.webSocketClose(wsClose1005, 1005, '');
    assert.equal(wsClose1005.closeCalls.length, 1);
    assert.equal(wsClose1005.closeCalls[0].code, undefined);

    // 9. 只读广播频道容忍 ping -> pong，拒绝其他上行消息并 1008 关闭
    hub.webSocketMessage(ws1, 'ping');
    assert.equal(ws1.received.at(-1), 'pong');
    hub.webSocketMessage(ws1, '{"evil":true}');
    assert.equal(ws1.closed?.code, 1008);

    const parsedMeta = parseReleaseMetadata(currentMock.release);
    assert.match(computeSnapshotEtag(parsedMeta), /^"v0\.7\.9-/);
    assert.equal(JSON.parse(formatReleaseFrame(parsedMeta)).type, 'release');
  });

  it('falls back to rate-limit-free GitHub web release + SHA256SUMS + Ed25519 verification when REST API returns 403', async () => {
    const signer = await createTestSigner();
    const mock = await buildMockGithubRelease('0.7.9', signer.signAsset);
    const sumsLines = mock.release.assets
      .filter((a) => !a.name.endsWith('.minisig') && a.name !== 'SHA256SUMS')
      .map((a) => `${a.digest.slice(7)}  ${a.name}`)
      .join('\n');

    const result = await fetchAndVerifyLatestRelease({
      publicKeyBase64: signer.publicKeyBase64,
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url === 'https://api.github.com/repos/solen-app/solen/releases/latest') {
          return new Response('rate limit exceeded', { status: 403 });
        }
        if (url === 'https://github.com/solen-app/solen/releases/latest') {
          return new Response(null, {
            status: 302,
            headers: { location: 'https://github.com/solen-app/solen/releases/tag/v0.7.9' },
          });
        }
        if (url.endsWith('/SHA256SUMS')) {
          return new Response(sumsLines + '\n', {
            status: 200,
            headers: { 'last-modified': 'Wed, 23 Dec 2026 07:52:44 GMT' },
          });
        }
        if (url.endsWith('.minisig')) {
          return new Response(mock.sigTexts.get(url) ?? '', { status: 200 });
        }
        if (method === 'HEAD') {
          const asset = mock.release.assets.find((a) => a.browser_download_url === url);
          assert.ok(asset, `Unexpected HEAD URL: ${url}`);
          return new Response(null, {
            status: 200,
            headers: {
              'content-length': String(asset.size),
              'last-modified': 'Wed, 23 Dec 2026 07:52:44 GMT',
            },
          });
        }
        throw new Error(`Unexpected fetch URL: ${method} ${url}`);
      },
    });

    assert.equal(result.notModified, false);
    if (!result.notModified) {
      assert.equal(result.snapshot.version, '0.7.9');
      assert.equal(result.snapshot.date, '2026-12-23');
      assert.equal(result.snapshot.files.macos.name, 'Solen_0.7.9_aarch64.dmg');
      assert.equal(result.snapshot.files.windows.name, 'solen_0.7.9_x64-setup.exe');
    }
  });
});
