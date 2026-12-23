import { compareSemver, fetchAndVerifyLatestRelease, parseSemver } from './verify.js';

const DEFAULT_COOLDOWN_MS = 20_000;
const EXPECTED_VERSION_COOLDOWN_MS = 5_000;
const COLD_START_RETRY_COOLDOWN_MS = 30_000;
const PUBLISH_BODY_LIMIT = 1024;

/**
 * 构造广播与首帧 JSON 文本：与 `solenapp.org/release.json` 同构并附加 `type` 与 `published_at`。
 *
 * @param {ReturnType<typeof import('./verify.js').parseReleaseMetadata>} snapshot
 */
export function formatReleaseFrame(snapshot) {
  return JSON.stringify({
    type: 'release',
    version: snapshot.version,
    date: snapshot.date,
    published_at: snapshot.published_at,
    files: snapshot.files,
  });
}

/**
 * 计算快照的弱无关强 ETag（基于版本与四个平台包的 SHA-256 前缀拼接）。
 *
 * @param {ReturnType<typeof import('./verify.js').parseReleaseMetadata>} snapshot
 */
export function computeSnapshotEtag(snapshot) {
  const tag = Object.keys(snapshot.files)
    .sort()
    .map((key) => snapshot.files[key].sha256.slice(0, 8))
    .join('');
  return `"v${snapshot.version}-${tag}"`;
}

/**
 * @param {string} headerValue
 * @param {string} etag
 */
function matchesIfNoneMatch(headerValue, etag) {
  const trimmed = headerValue.trim();
  if (trimmed === '*') return true;
  const cleanTarget = etag.replace(/^W\//, '');
  return trimmed
    .split(',')
    .map((part) => part.trim().replace(/^W\//, ''))
    .includes(cleanTarget);
}

/**
 * 独立于 `cloudflare:workers` 基类的 Durable Object 业务逻辑，便于在 Cloudflare Workers 与 Node 测试中共享。
 */
export class UpdatesHubLogic {
  /**
   * @param {{
   *   storage: { sql: { exec: (sql: string, ...params: unknown[]) => { toArray(): any[] } } };
   *   acceptWebSocket: (ws: any) => void;
   *   getWebSockets: () => any[];
   *   setWebSocketAutoResponse?: (pair: any) => void;
   * }} ctx
   * @param {{ GITHUB_TOKEN?: string }} env
   * @param {{
   *   fetchImpl?: typeof fetch;
   *   now?: () => number;
   *   createWebSocketPair?: () => [any, any];
   *   publicKeyBase64?: string;
   * }} [deps]
   */
  constructor(ctx, env, deps = {}) {
    this.ctx = ctx;
    this.env = env ?? {};
    this.fetchImpl = deps.fetchImpl ?? fetch;
    this.now = deps.now ?? (() => Date.now());
    this.createWebSocketPair =
      deps.createWebSocketPair ??
      (() => {
        const PairCtor = /** @type {{ WebSocketPair?: new () => [any, any] }} */ (
          /** @type {unknown} */ (globalThis)
        ).WebSocketPair;
        if (!PairCtor) {
          throw new Error('WebSocketPair is unavailable in this runtime');
        }
        const pair = new PairCtor();
        return [pair[0], pair[1]];
      });
    this.publicKeyBase64 = deps.publicKeyBase64;

    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS release_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        version TEXT NOT NULL,
        snapshot_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS sync_meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        last_attempt_ms INTEGER NOT NULL,
        last_success_ms INTEGER NOT NULL
      )
    `);
  }

  /** @returns {{ version: string; snapshot: any; snapshotJson: string } | null} */
  readState() {
    const rows = this.ctx.storage.sql
      .exec('SELECT version, snapshot_json FROM release_state WHERE id = 1')
      .toArray();
    if (rows.length === 0) return null;
    const row = rows[0];
    return {
      version: String(row.version),
      snapshotJson: String(row.snapshot_json),
      snapshot: JSON.parse(String(row.snapshot_json)),
    };
  }

  /** @returns {{ lastAttemptMs: number; lastSuccessMs: number }} */
  readSyncMeta() {
    const rows = this.ctx.storage.sql
      .exec('SELECT last_attempt_ms, last_success_ms FROM sync_meta WHERE id = 1')
      .toArray();
    if (rows.length === 0) {
      return { lastAttemptMs: 0, lastSuccessMs: 0 };
    }
    return {
      lastAttemptMs: Number(rows[0].last_attempt_ms) || 0,
      lastSuccessMs: Number(rows[0].last_success_ms) || 0,
    };
  }

  /**
   * @param {number} lastAttemptMs
   * @param {number} lastSuccessMs
   */
  writeSyncMeta(lastAttemptMs, lastSuccessMs) {
    this.ctx.storage.sql.exec(
      `INSERT INTO sync_meta (id, last_attempt_ms, last_success_ms) VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET last_attempt_ms = excluded.last_attempt_ms, last_success_ms = excluded.last_success_ms`,
      lastAttemptMs,
      lastSuccessMs,
    );
  }

  /**
   * @param {any} snapshot
   */
  writeState(snapshot) {
    const snapshotJson = JSON.stringify(snapshot);
    const updatedAt = new Date(this.now()).toISOString();
    this.ctx.storage.sql.exec(
      `INSERT INTO release_state (id, version, snapshot_json, updated_at) VALUES (1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         version = excluded.version,
         snapshot_json = excluded.snapshot_json,
         updated_at = excluded.updated_at`,
      snapshot.version,
      snapshotJson,
      updatedAt,
    );
    return snapshotJson;
  }

  /**
   * 冷启动时若 SQLite 为空，在冷却窗口允许的情况下自动向 GitHub + Ed25519 拉取初始快照。
   */
  async ensureColdStartSnapshot() {
    const existing = this.readState();
    if (existing !== null) return existing;

    const nowMs = this.now();
    const meta = this.readSyncMeta();
    if (meta.lastAttemptMs > 0 && nowMs - meta.lastAttemptMs < COLD_START_RETRY_COOLDOWN_MS) {
      return null;
    }
    this.writeSyncMeta(nowMs, meta.lastSuccessMs);
    try {
      const snapshot = await fetchAndVerifyLatestRelease({
        fetchImpl: this.fetchImpl,
        githubToken: this.env.GITHUB_TOKEN,
        publicKeyBase64: this.publicKeyBase64,
      });
      const snapshotJson = this.writeState(snapshot);
      this.writeSyncMeta(nowMs, this.now());
      return { version: snapshot.version, snapshot, snapshotJson };
    } catch {
      return null;
    }
  }

  /**
   * @param {Request} request
   * @returns {Promise<Response>}
   */
  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === '/updates/live') {
      return this.handleLive(request);
    }
    if (url.pathname === '/updates/latest') {
      return this.handleLatest(request);
    }
    if (url.pathname === '/updates/publish') {
      return this.handlePublish(request);
    }
    return new Response('Not Found', {
      status: 404,
      headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    });
  }

  /**
   * 处理 `GET /updates/live` 只读匿名 WebSocket 升级：不记录任何客户端标识或 Cookie，握手后立即下发最新快照首帧。
   *
   * @param {Request} request
   */
  async handleLive(request) {
    if (request.method !== 'GET') {
      return new Response('Use GET.', {
        status: 405,
        headers: { Allow: 'GET', 'Cache-Control': 'no-store' },
      });
    }
    const upgrade = request.headers.get('upgrade');
    if (!upgrade || upgrade.toLowerCase() !== 'websocket') {
      return new Response('Expected Upgrade: websocket', {
        status: 426,
        headers: { Upgrade: 'websocket', 'Cache-Control': 'no-store' },
      });
    }

    const state = await this.ensureColdStartSnapshot();
    const [client, server] = this.createWebSocketPair();
    this.ctx.acceptWebSocket(server);
    if (state !== null) {
      try {
        server.send(formatReleaseFrame(state.snapshot));
      } catch {
        try {
          server.close(1011, 'Failed to deliver initial snapshot');
        } catch {
          // ignore
        }
      }
    }

    // Cloudflare Workers 支持 101 + webSocket；Node 测试环境中 Response 构造器不允许 101，按测试分支回退普通对象。
    try {
      return new Response(null, /** @type {ResponseInit} */ (/** @type {unknown} */ ({ status: 101, webSocket: client })));
    } catch {
      return /** @type {any} */ ({ status: 101, webSocket: client, headers: new Headers() });
    }
  }

  /**
   * 处理 `GET /updates/latest`：返回最新经 Ed25519 验签的桌面发布快照，支持 `If-None-Match` 304。
   *
   * @param {Request} request
   */
  async handleLatest(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Use GET or HEAD.', {
        status: 405,
        headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' },
      });
    }
    const state = await this.ensureColdStartSnapshot();
    if (state === null) {
      return Response.json(
        { error: 'Release snapshot temporarily unavailable.' },
        {
          status: 503,
          headers: {
            'Cache-Control': 'no-store',
            'Access-Control-Allow-Origin': '*',
            'X-Content-Type-Options': 'nosniff',
          },
        },
      );
    }

    const etag = computeSnapshotEtag(state.snapshot);
    const headers = new Headers({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-cache',
      ETag: etag,
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff',
    });

    const ifNoneMatch = request.headers.get('if-none-match');
    if (ifNoneMatch !== null && matchesIfNoneMatch(ifNoneMatch, etag)) {
      return new Response(null, { status: 304, headers });
    }
    if (request.method === 'HEAD') {
      return new Response(null, { status: 200, headers });
    }
    return new Response(state.snapshotJson, { status: 200, headers });
  }

  /**
   * 处理 `POST /updates/publish`：免静态口令，直接向 GitHub 官方 Release 拉取并用 `update.pub` Ed25519 验签，
   * 仅当版本通过双重核验且高于已存版本时原子落库并唤醒广播。
   *
   * @param {Request} request
   */
  async handlePublish(request) {
    if (request.method !== 'POST') {
      return new Response('Use POST.', {
        status: 405,
        headers: { Allow: 'POST', 'Cache-Control': 'no-store' },
      });
    }

    /** @type {string | null} */
    let expectedVersion = null;
    const rawBody = await request.text();
    if (rawBody.length > PUBLISH_BODY_LIMIT) {
      return Response.json(
        { error: 'Request body too large.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } },
      );
    }
    if (rawBody.trim() !== '') {
      let body;
      try {
        body = JSON.parse(rawBody);
      } catch {
        return Response.json(
          { error: 'Invalid JSON request body.' },
          { status: 400, headers: { 'Cache-Control': 'no-store' } },
        );
      }
      if (body !== null && typeof body === 'object' && body.expected_version !== undefined) {
        if (typeof body.expected_version !== 'string') {
          return Response.json(
            { error: 'expected_version must be a semver string.' },
            { status: 400, headers: { 'Cache-Control': 'no-store' } },
          );
        }
        try {
          parseSemver(body.expected_version);
          expectedVersion = body.expected_version;
        } catch {
          return Response.json(
            { error: 'expected_version must be a valid major.minor.patch string.' },
            { status: 400, headers: { 'Cache-Control': 'no-store' } },
          );
        }
      }
    }

    const stored = this.readState();
    // 已处于目标或更高版本时直接短路，0 次 GitHub API 请求
    if (stored !== null && expectedVersion !== null && compareSemver(stored.version, expectedVersion) >= 0) {
      return Response.json(
        { status: 'unchanged', version: stored.version, notified: 0 },
        { status: 200, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const nowMs = this.now();
    const meta = this.readSyncMeta();
    const wantsNewer =
      expectedVersion !== null && (stored === null || compareSemver(expectedVersion, stored.version) > 0);
    const cooldownMs = wantsNewer ? EXPECTED_VERSION_COOLDOWN_MS : DEFAULT_COOLDOWN_MS;
    if (meta.lastAttemptMs > 0 && nowMs - meta.lastAttemptMs < cooldownMs) {
      const retryAfterSec = Math.max(1, Math.ceil((cooldownMs - (nowMs - meta.lastAttemptMs)) / 1000));
      return Response.json(
        {
          status: 'throttled',
          version: stored?.version ?? null,
          retry_after: retryAfterSec,
        },
        {
          status: 429,
          headers: {
            'Cache-Control': 'no-store',
            'Retry-After': String(retryAfterSec),
          },
        },
      );
    }

    this.writeSyncMeta(nowMs, meta.lastSuccessMs);

    let verified;
    try {
      verified = await fetchAndVerifyLatestRelease({
        fetchImpl: this.fetchImpl,
        githubToken: this.env.GITHUB_TOKEN,
        publicKeyBase64: this.publicKeyBase64,
      });
    } catch (error) {
      return Response.json(
        {
          status: 'verification_failed',
          error: error instanceof Error ? error.message : 'Release verification failed.',
        },
        { status: 502, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    if (stored !== null) {
      const cmp = compareSemver(verified.version, stored.version);
      if (cmp < 0) {
        return Response.json(
          {
            status: 'downgrade_rejected',
            stored_version: stored.version,
            upstream_version: verified.version,
          },
          { status: 409, headers: { 'Cache-Control': 'no-store' } },
        );
      }
      if (cmp === 0 && JSON.stringify(verified) === stored.snapshotJson) {
        this.writeSyncMeta(nowMs, this.now());
        return Response.json(
          { status: 'unchanged', version: stored.version, notified: 0 },
          { status: 200, headers: { 'Cache-Control': 'no-store' } },
        );
      }
    }

    this.writeState(verified);
    this.writeSyncMeta(nowMs, this.now());

    const frame = formatReleaseFrame(verified);
    let notified = 0;
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(frame);
        notified += 1;
      } catch {
        try {
          ws.close(1011, 'Broadcast delivery failed');
        } catch {
          // ignore
        }
      }
    }

    return Response.json(
      {
        status: 'published',
        version: verified.version,
        notified,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  /**
   * 广播频道严格只读：除轻量心跳 `"ping"` 外拒绝一切客户端上行消息，防止反复唤醒休眠 DO。
   *
   * @param {any} ws
   * @param {string | ArrayBuffer} message
   */
  webSocketMessage(ws, message) {
    if (message === 'ping') {
      try {
        ws.send('pong');
      } catch {
        // ignore
      }
      return;
    }
    try {
      ws.close(1008, 'Read-only broadcast channel');
    } catch {
      // ignore
    }
  }

  /**
   * @param {any} ws
   * @param {number} code
   * @param {string} reason
   */
  webSocketClose(ws, code, reason) {
    try {
      ws.close(code, reason);
    } catch {
      // ignore
    }
  }

  /** @param {any} ws */
  webSocketError(ws) {
    try {
      ws.close(1011, 'WebSocket error');
    } catch {
      // ignore
    }
  }
}
