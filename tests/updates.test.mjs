import assert from 'node:assert/strict';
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
 * 构造符合 GitHub `releases/latest` 结构的完整发布响应与对应 `.minisig` 映射。
 *
 * @param {string} version
 * @param {(version: string, name: string) => Promise<string>} signAsset
 */
async function buildMockGithubRelease(version, signAsset) {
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
    sigTexts.set(prefix + sigName, sigText);
    const hex = String(idx).repeat(64).slice(0, 64);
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
      size: Buffer.byteLength(sigText, 'utf8'),
      digest: `sha256:${'a'.repeat(63)}${idx}`,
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
  /** @type {{ last_attempt_ms: number; last_success_ms: number } | null} */
  let syncRow = null;
  /** @type {Set<any>} */
  const sockets = new Set();

  const ctx = {
    storage: {
      sql: {
        /** @param {string} sql @param {...unknown} params */
        exec(sql, ...params) {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          if (normalized.startsWith('CREATE TABLE')) {
            return { toArray: () => [] };
          }
          if (normalized.startsWith('SELECT version, snapshot_json FROM release_state')) {
            return { toArray: () => (releaseRow ? [releaseRow] : []) };
          }
          if (normalized.startsWith('SELECT last_attempt_ms, last_success_ms FROM sync_meta')) {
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
    /** @type {{ code: number; reason: string } | null} */
    let closed = null;
    const server = {
      received,
      get closed() {
        return closed;
      },
      /** @param {string} msg */
      send(msg) {
        if (closed) throw new Error('Socket closed');
        received.push(msg);
      },
      /** @param {number} code @param {string} reason */
      close(code, reason) {
        closed = { code, reason };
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

    // 1. 篡改期望文件名（冒充另一文件）
    assert.equal(
      await verifyMinisignTrustedComment(
        REAL_V079_MACOS_MINISIG,
        'solen 0.7.9 solen_0.7.9_x64-setup.exe',
        UPDATE_PUBLIC_KEY,
      ),
      false,
    );

    // 2. 篡改版本号
    assert.equal(
      await verifyMinisignTrustedComment(
        REAL_V079_MACOS_MINISIG,
        'solen 0.7.10 Solen_0.7.9_aarch64.dmg',
        UPDATE_PUBLIC_KEY,
      ),
      false,
    );

    // 3. 篡改全局签名中任意一个字符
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

    // 4. 错误公钥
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
  it('rejects untrusted redirect hosts and tampered signature payloads', async () => {
    const signer = await createTestSigner();
    const { release, sigTexts } = await buildMockGithubRelease('0.7.9', signer.signAsset);

    // 1. 恶意重定向到非白名单主机必须拒绝
    await assert.rejects(
      () =>
        fetchAndVerifyLatestRelease({
          publicKeyBase64: signer.publicKeyBase64,
          fetchImpl: async (input) => {
            const url = String(input);
            if (url.endsWith('/releases/latest')) {
              return Response.json(release);
            }
            return new Response(null, {
              status: 302,
              headers: { location: 'https://evil.example.com/fake.minisig' },
            });
          },
        }),
      /Blocked untrusted redirect host/,
    );

    // 2. 篡改其中一份签名必须拒绝
    const firstKey = [...sigTexts.keys()][0];
    const brokenTexts = new Map(sigTexts);
    const orig = brokenTexts.get(firstKey) ?? '';
    brokenTexts.set(firstKey, orig.replace('trusted comment: ', 'trusted comment: X'));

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
      /Unexpected signature size|Ed25519 minisign verification failed/,
    );
  });

  it('delivers initial snapshot on WS connect, broadcasts newer verified release, rejects downgrades, throttles abuse, and enforces read-only WS', async () => {
    const signer = await createTestSigner();
    let currentMock = await buildMockGithubRelease('0.7.9', signer.signAsset);
    let githubApiCalls = 0;
    let clockMs = 1_700_000_000_000;

    /** @type {typeof fetch} */
    const fakeFetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/releases/latest')) {
        githubApiCalls += 1;
        return Response.json(currentMock.release);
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
      new Request('https://solenapp.org/updates/live', {
        headers: { Upgrade: 'websocket' },
      }),
    );
    assert.equal(ws1Res.status, 101);
    const ws1 = /** @type {any} */ (ws1Res).webSocket.server;
    assert.equal(ws1.received.length, 1);
    const frame1 = JSON.parse(ws1.received[0]);
    assert.equal(frame1.type, 'release');
    assert.equal(frame1.version, '0.7.9');
    assert.equal(frame1.files.macos.name, 'Solen_0.7.9_aarch64.dmg');
    assert.equal(githubApiCalls, 1);

    // 2. GET /updates/latest 支持 ETag -> 304
    const latestRes = await hub.fetch(new Request('https://solenapp.org/updates/latest'));
    assert.equal(latestRes.status, 200);
    const etag = latestRes.headers.get('etag');
    assert.ok(etag && etag.startsWith('"v0.7.9-'));
    const latestNotMod = await hub.fetch(
      new Request('https://solenapp.org/updates/latest', { headers: { 'If-None-Match': etag } }),
    );
    assert.equal(latestNotMod.status, 304);

    // 3. POST /updates/publish 携带已一致的 expected_version: 0.7.9 -> 短路返回 unchanged，0 次 GitHub API 调用
    const shortCircuit = await hub.fetch(
      new Request('https://solenapp.org/updates/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expected_version: '0.7.9' }),
      }),
    );
    assert.equal(shortCircuit.status, 200);
    assert.deepEqual(await shortCircuit.json(), { status: 'unchanged', version: '0.7.9', notified: 0 });
    assert.equal(githubApiCalls, 1);

    // 4. 冷却期内无 expected_version 高频触发 -> 429 节流
    const throttled = await hub.fetch(
      new Request('https://solenapp.org/updates/publish', { method: 'POST' }),
    );
    assert.equal(throttled.status, 429);
    assert.equal(githubApiCalls, 1);

    // 5. 发布 v0.7.10，推进时间超过 5s 冷却并带 expected_version 触发 -> 验签成功并立即广播给在线 ws1
    currentMock = await buildMockGithubRelease('0.7.10', signer.signAsset);
    clockMs += 6_000;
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
    const frame2 = JSON.parse(ws1.received[1]);
    assert.equal(frame2.version, '0.7.10');
    assert.equal(frame2.files.windows.name, 'solen_0.7.10_x64-setup.exe');

    // 6. 上游若回退旧版 v0.7.9，严格拒绝降级返回 409
    currentMock = await buildMockGithubRelease('0.7.9', signer.signAsset);
    clockMs += 25_000;
    const downgrade = await hub.fetch(
      new Request('https://solenapp.org/updates/publish', { method: 'POST' }),
    );
    assert.equal(downgrade.status, 409);

    // 7. 只读广播频道仅容忍 ping -> pong，发送任意其它数据直接 1008 关闭
    hub.webSocketMessage(ws1, 'ping');
    assert.equal(ws1.received.at(-1), 'pong');
    assert.equal(ws1.closed, null);

    hub.webSocketMessage(ws1, '{"evil":true}');
    assert.equal(ws1.closed?.code, 1008);
    assert.equal(ctx.getWebSockets().length, 0);

    // 8. 非 Upgrade 请求 /updates/live 返回 426
    const nonUpgrade = await hub.fetch(new Request('https://solenapp.org/updates/live'));
    assert.equal(nonUpgrade.status, 426);

    // 9. 辅助函数 sanity check
    const parsedMeta = parseReleaseMetadata(currentMock.release);
    assert.match(computeSnapshotEtag(parsedMeta), /^"v0\.7\.9-/);
    assert.equal(JSON.parse(formatReleaseFrame(parsedMeta)).type, 'release');
  });
});
