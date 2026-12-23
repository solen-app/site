import { compareSemver, fetchAndVerifyLatestRelease, parseSemver, readLimitedBytes } from './verify.js';

const SYNC_COOLDOWN_MS = 30_000;
const COLD_START_FAILURE_COOLDOWN_MS = 30_000;
export const PUBLISH_BODY_LIMIT = 1024;
const CLOSE_REASON_MAX_BYTES = 123;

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
 * 计算快照的强 ETag（基于版本与四个平台包的 SHA-256 前缀拼接）。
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
 * 校验 WebSocket 关闭码是否为 RFC 6455 / Cloudflare workerd 允许在出站 Close 帧中发送的状态码。
 *
 * @param {number} code
 */
function isSendableCloseCode(code) {
  return code === 1000 || (code >= 3000 && code <= 4999);
}

/**
 * 截断 Close 原因文本至合法 UTF-8 字节上限（<= 123 字节）。
 *
 * @param {string} reason
 */
function safeCloseReason(reason) {
  if (typeof reason !== 'string' || reason.length === 0) return '';
  const bytes = new TextEncoder().encode(reason);
  if (bytes.byteLength <= CLOSE_REASON_MAX_BYTES) return reason;
  return '';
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
    /** @type {Promise<{ outcome: 'published' | 'unchanged' | 'downgrade' | 'conflict' | 'failed'; version?: string; storedVersion?: string; upstreamVersion?: string; notified?: number; error?: string }> | null} */
    this.inflightSync = null;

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
        last_success_ms INTEGER NOT NULL,
        github_etag TEXT
      )
    `);
    // 兼容已建旧表缺少 github_etag 列的平滑升级
    const cols = this.ctx.storage.sql.exec('PRAGMA table_info(sync_meta)').toArray();
    if (cols.length > 0 && !cols.some((col) => col.name === 'github_etag')) {
      this.ctx.storage.sql.exec('ALTER TABLE sync_meta ADD COLUMN github_etag TEXT');
    }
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

  /** @returns {{ lastAttemptMs: number; lastSuccessMs: number; githubEtag: string | null }} */
  readSyncMeta() {
    const rows = this.ctx.storage.sql
      .exec('SELECT last_attempt_ms, last_success_ms, github_etag FROM sync_meta WHERE id = 1')
      .toArray();
    if (rows.length === 0) {
      return { lastAttemptMs: 0, lastSuccessMs: 0, githubEtag: null };
    }
    return {
      lastAttemptMs: Number(rows[0].last_attempt_ms) || 0,
      lastSuccessMs: Number(rows[0].last_success_ms) || 0,
      githubEtag: typeof rows[0].github_etag === 'string' ? rows[0].github_etag : null,
    };
  }

  /**
   * @param {number} lastAttemptMs
   * @param {number} lastSuccessMs
   * @param {string | null} githubEtag
   */
  writeSyncMeta(lastAttemptMs, lastSuccessMs, githubEtag) {
    this.ctx.storage.sql.exec(
      `INSERT INTO sync_meta (id, last_attempt_ms, last_success_ms, github_etag) VALUES (1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         last_attempt_ms = excluded.last_attempt_ms,
         last_success_ms = excluded.last_success_ms,
         github_etag = excluded.github_etag`,
      lastAttemptMs,
      lastSuccessMs,
      githubEtag,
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
   * 向全部已连接 WebSocket 广播新版快照帧。
   *
   * @param {any} snapshot
   * @returns {number}
   */
  broadcastSnapshot(snapshot) {
    const frame = formatReleaseFrame(snapshot);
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
    return notified;
  }

  /**
   * 单飞（single-flight）上游同步：保证同一时刻最多一个 GitHub + Ed25519 校验在途，
   * 并在 await 完成后写库前重新读取 SQLite 当前状态，彻底杜绝异步 TOCTOU 降级或并发竞态。
   *
   * @param {{ broadcastOnWrite: boolean }} opts
   */
  async runSerializedSync(opts) {
    if (this.inflightSync !== null) {
      return this.inflightSync;
    }

    const job = (async () => {
      const attemptMs = this.now();
      const meta = this.readSyncMeta();
      const before = this.readState();
      this.writeSyncMeta(attemptMs, meta.lastSuccessMs, meta.githubEtag);

      let fetched;
      try {
        fetched = await fetchAndVerifyLatestRelease({
          fetchImpl: this.fetchImpl,
          githubToken: this.env.GITHUB_TOKEN,
          publicKeyBase64: this.publicKeyBase64,
          ifNoneMatch: before !== null ? meta.githubEtag : null,
        });
      } catch (error) {
        return /** @type {const} */ ({
          outcome: 'failed',
          error: error instanceof Error ? error.message : 'Release verification failed.',
        });
      }

      // 关键防线：await 返回后重新读取最新已存状态，杜绝并发 TOCTOU 覆盖更高版本。
      const latestStored = this.readState();

      if (fetched.notModified) {
        this.writeSyncMeta(attemptMs, this.now(), fetched.etag ?? meta.githubEtag);
        if (latestStored !== null) {
          return /** @type {const} */ ({
            outcome: 'unchanged',
            version: latestStored.version,
            notified: 0,
          });
        }
        return /** @type {const} */ ({
          outcome: 'failed',
          error: 'Received 304 Not Modified without a stored release snapshot.',
        });
      }

      const verified = fetched.snapshot;
      if (latestStored !== null) {
        const cmp = compareSemver(verified.version, latestStored.version);
        if (cmp < 0) {
          return /** @type {const} */ ({
            outcome: 'downgrade',
            storedVersion: latestStored.version,
            upstreamVersion: verified.version,
          });
        }
        if (cmp === 0) {
          if (JSON.stringify(verified) === latestStored.snapshotJson) {
            this.writeSyncMeta(attemptMs, this.now(), fetched.etag ?? meta.githubEtag);
            return /** @type {const} */ ({
              outcome: 'unchanged',
              version: latestStored.version,
              notified: 0,
            });
          }
          return /** @type {const} */ ({
            outcome: 'conflict',
            storedVersion: latestStored.version,
            upstreamVersion: verified.version,
          });
        }
      }

      this.writeState(verified);
      this.writeSyncMeta(attemptMs, this.now(), fetched.etag ?? meta.githubEtag);
      const notified = opts.broadcastOnWrite ? this.broadcastSnapshot(verified) : 0;
      return /** @type {const} */ ({
        outcome: 'published',
        version: verified.version,
        notified,
      });
    })();

    this.inflightSync = job;
    try {
      return await job;
    } finally {
      if (this.inflightSync === job) {
        this.inflightSync = null;
      }
    }
  }

  /**
   * 冷启动时若 SQLite 为空，通过 single-flight 共享一次上游校验，避免并发请求返回 503 或丢失首帧。
   */
  async ensureColdStartSnapshot() {
    const existing = this.readState();
    if (existing !== null) return existing;

    if (this.inflightSync !== null) {
      await this.inflightSync;
      return this.readState();
    }

    const nowMs = this.now();
    const meta = this.readSyncMeta();
    if (meta.lastAttemptMs > 0 && nowMs - meta.lastAttemptMs < COLD_START_FAILURE_COOLDOWN_MS) {
      return null;
    }

    await this.runSerializedSync({ broadcastOnWrite: false });
    return this.readState();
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
        headers: { Allow: 'GET', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
      });
    }
    const upgrade = request.headers.get('upgrade');
    if (!upgrade || upgrade.toLowerCase() !== 'websocket') {
      return new Response('Expected Upgrade: websocket', {
        status: 426,
        headers: { Upgrade: 'websocket', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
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
        headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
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
   * 仅当版本通过双重核验且严格高于已存版本时原子落库并唤醒广播。
   *
   * @param {Request} request
   */
  async handlePublish(request) {
    if (request.method !== 'POST') {
      return new Response('Use POST.', {
        status: 405,
        headers: { Allow: 'POST', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
      });
    }

    /** @type {string | null} */
    let expectedVersion = null;
    let rawBytes;
    try {
      rawBytes = await readLimitedBytes(request, PUBLISH_BODY_LIMIT);
    } catch {
      return Response.json(
        { error: 'Request body too large.' },
        { status: 413, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
      );
    }

    const rawBody = new TextDecoder('utf-8').decode(rawBytes);
    if (rawBody.trim() !== '') {
      let body;
      try {
        body = JSON.parse(rawBody);
      } catch {
        return Response.json(
          { error: 'Invalid JSON request body.' },
          { status: 400, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
        );
      }
      if (body !== null && typeof body === 'object' && body.expected_version !== undefined) {
        if (typeof body.expected_version !== 'string') {
          return Response.json(
            { error: 'expected_version must be a semver string.' },
            { status: 400, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
          );
        }
        try {
          parseSemver(body.expected_version);
          expectedVersion = body.expected_version;
        } catch {
          return Response.json(
            { error: 'expected_version must be a valid major.minor.patch string.' },
            { status: 400, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
          );
        }
      }
    }

    const stored = this.readState();
    // 已处于目标或更高版本时直接短路，0 次 GitHub API 请求
    if (stored !== null && expectedVersion !== null && compareSemver(stored.version, expectedVersion) >= 0) {
      return Response.json(
        { status: 'unchanged', version: stored.version, notified: 0 },
        { status: 200, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
      );
    }

    // 若已有在途同步，直接共享其结果；否则统一执行 30s 冷却防刷（绝不因匿名自报版本号放宽冷却）
    if (this.inflightSync === null) {
      const nowMs = this.now();
      const meta = this.readSyncMeta();
      if (meta.lastAttemptMs > 0 && nowMs - meta.lastAttemptMs < SYNC_COOLDOWN_MS) {
        const retryAfterSec = Math.max(1, Math.ceil((SYNC_COOLDOWN_MS - (nowMs - meta.lastAttemptMs)) / 1000));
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
              'X-Content-Type-Options': 'nosniff',
            },
          },
        );
      }
    }

    const result = await this.runSerializedSync({ broadcastOnWrite: true });
    if (result.outcome === 'failed') {
      return Response.json(
        { status: 'verification_failed', error: result.error },
        { status: 502, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
      );
    }
    if (result.outcome === 'downgrade') {
      return Response.json(
        {
          status: 'downgrade_rejected',
          stored_version: result.storedVersion,
          upstream_version: result.upstreamVersion,
        },
        { status: 409, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
      );
    }
    if (result.outcome === 'conflict') {
      return Response.json(
        {
          status: 'snapshot_conflict',
          stored_version: result.storedVersion,
          upstream_version: result.upstreamVersion,
        },
        { status: 409, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
      );
    }
    return Response.json(
      {
        status: result.outcome,
        version: result.version,
        notified: result.notified ?? 0,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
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
   * 妥善处理 RFC 6455 / workerd 保留关闭码（1005/1006/1015 不可作为出站关闭码回写）。
   *
   * @param {any} ws
   * @param {number} code
   * @param {string} reason
   */
  webSocketClose(ws, code, reason) {
    if (code === 1006) {
      return;
    }
    try {
      if (isSendableCloseCode(code)) {
        ws.close(code, safeCloseReason(reason));
      } else {
        ws.close();
      }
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
