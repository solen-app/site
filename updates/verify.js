/**
 * Solen 官方发布元数据校验与 minisign Ed25519 验签（零外部依赖，兼容 Cloudflare Workers 与 Node.js）。
 *
 * 硬编码公钥与主仓 `apps/desktop/update.pub` 逐字节一致；发布端点无需静态明文密钥，
 * 仅接受经 GitHub 官方 Release 与 `update.pub` Ed25519 真实签名双重核验的正式稳定版。
 */

export const UPDATE_PUBLIC_KEY = 'RWQgA0er9BRPhbzUYlS3zJ4QJW6TDexjhlB5k2TtMOOcslrLP+tqAAAN';
export const GITHUB_LATEST_RELEASE_URL = 'https://api.github.com/repos/solen-app/solen/releases/latest';
export const GITHUB_WEB_LATEST_RELEASE_URL = 'https://github.com/solen-app/solen/releases/latest';
const GITHUB_DOWNLOAD_PREFIX = 'https://github.com/solen-app/solen/releases/download/';
const SHA256SUMS_MAX_BYTES = 16384;

const ALLOWED_REDIRECT_HOSTS = new Set([
  'release-assets.githubusercontent.com',
  'objects.githubusercontent.com',
  'github-releases.githubusercontent.com',
]);

const SIGNATURE_MAX_BYTES = 4096;
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;

/**
 * 比较两个 `主.次.修订` 语义化版本；返回 `-1` / `0` / `1`。
 *
 * @param {string} a
 * @param {string} b
 * @returns {-1 | 0 | 1}
 */
export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] < pb[i]) return -1;
    if (pa[i] > pb[i]) return 1;
  }
  return 0;
}

/**
 * @param {string} version
 * @returns {[number, number, number]}
 */
export function parseSemver(version) {
  const match = SEMVER_RE.exec(version);
  if (!match) {
    throw new Error(`Invalid semantic version: ${version}`);
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/**
 * @param {string} base64
 * @returns {Uint8Array}
 */
function decodeBase64(base64) {
  const cleaned = base64.trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned) || cleaned.length % 4 !== 0) {
    throw new Error('Invalid base64 encoding');
  }
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * 计算字节序列的十六进制 SHA-256 摘要。
 *
 * @param {Uint8Array} bytes
 * @returns {Promise<string>}
 */
async function sha256Hex(bytes) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', copy));
  let hex = '';
  for (let i = 0; i < digest.length; i += 1) {
    hex += digest[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * 按字节上限流式读取响应体，防止超长响应消耗 Worker 内存。
 *
 * @param {Response} response
 * @param {number} limit
 * @returns {Promise<Uint8Array>}
 */
export async function readLimitedBytes(response, limit) {
  const contentLength = response.headers.get('content-length');
  if (contentLength !== null && /^\d+$/.test(contentLength.trim()) && Number(contentLength.trim()) > limit) {
    await response.body?.cancel();
    throw new Error(`Response exceeds ${limit} byte limit`);
  }
  if (!response.body) {
    return new Uint8Array(0);
  }
  const reader = response.body.getReader();
  /** @type {Uint8Array[]} */
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw new Error(`Response exceeds ${limit} byte limit`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * 解析 minisign 公钥（42 字节：`Ed` + 8 字节 keyId + 32 字节 Ed25519 公钥）。
 *
 * @param {string} publicKeyBase64
 * @returns {{ keyId: Uint8Array; rawKey: Uint8Array }}
 */
export function parseMinisignPublicKey(publicKeyBase64) {
  const bytes = decodeBase64(publicKeyBase64);
  if (bytes.length !== 42) {
    throw new Error(`Invalid minisign public key length: ${bytes.length}`);
  }
  if (bytes[0] !== 0x45 || bytes[1] !== 0x64) {
    throw new Error('Unexpected minisign public key algorithm prefix');
  }
  return {
    keyId: bytes.slice(2, 10),
    rawKey: bytes.slice(10, 42),
  };
}

/**
 * 解析四行 minisign 签名文本。
 *
 * @param {string} text
 * @returns {{ algorithm: 'ED' | 'Ed'; keyId: Uint8Array; signature: Uint8Array; trustedComment: string; globalSignature: Uint8Array }}
 */
export function parseMinisignSignature(text) {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\n+$/, '');
  const lines = normalized.split('\n');
  if (lines.length !== 4) {
    throw new Error(`Expected 4 lines in minisign signature, got ${lines.length}`);
  }
  if (!lines[0].startsWith('untrusted comment: ')) {
    throw new Error('Missing untrusted comment header');
  }
  const sigBlock = decodeBase64(lines[1]);
  if (sigBlock.length !== 74) {
    throw new Error(`Invalid minisign signature block length: ${sigBlock.length}`);
  }
  let algorithm;
  if (sigBlock[0] === 0x45 && sigBlock[1] === 0x44) {
    algorithm = /** @type {'ED'} */ ('ED');
  } else if (sigBlock[0] === 0x45 && sigBlock[1] === 0x64) {
    algorithm = /** @type {'Ed'} */ ('Ed');
  } else {
    throw new Error('Unsupported minisign signature algorithm');
  }
  const trustedPrefix = 'trusted comment: ';
  if (!lines[2].startsWith(trustedPrefix)) {
    throw new Error('Missing trusted comment line');
  }
  const trustedComment = lines[2].slice(trustedPrefix.length);
  const globalSignature = decodeBase64(lines[3]);
  if (globalSignature.length !== 64) {
    throw new Error(`Invalid minisign global signature length: ${globalSignature.length}`);
  }
  return {
    algorithm,
    keyId: sigBlock.slice(2, 10),
    signature: sigBlock.slice(10, 74),
    trustedComment,
    globalSignature,
  };
}

/**
 * 使用 WebCrypto Ed25519 校验 minisign 签名中的 `keyId`、`trusted comment` 与全局签名。
 *
 * minisign 规范：`globalSignature = Ed25519.Sign(secretKey, signature[64] || utf8(trustedComment))`。
 * 只要通过 Solen 官方公钥验签，即密码学证明持有 `MINISIGN_SECRET_KEY` 的发版流水线签发了该版本与文件名。
 *
 * @param {string} signatureText
 * @param {string} expectedTrustedComment
 * @param {string} [publicKeyBase64]
 * @returns {Promise<boolean>}
 */
export async function verifyMinisignTrustedComment(
  signatureText,
  expectedTrustedComment,
  publicKeyBase64 = UPDATE_PUBLIC_KEY,
) {
  let pub;
  let parsed;
  try {
    pub = parseMinisignPublicKey(publicKeyBase64);
    parsed = parseMinisignSignature(signatureText);
  } catch {
    return false;
  }

  for (let i = 0; i < 8; i += 1) {
    if (pub.keyId[i] !== parsed.keyId[i]) {
      return false;
    }
  }
  if (parsed.trustedComment !== expectedTrustedComment) {
    return false;
  }

  const commentBytes = new TextEncoder().encode(parsed.trustedComment);
  const signedPayload = new Uint8Array(parsed.signature.length + commentBytes.length);
  signedPayload.set(parsed.signature, 0);
  signedPayload.set(commentBytes, parsed.signature.length);

  try {
    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      pub.rawKey,
      { name: 'Ed25519' },
      false,
      ['verify'],
    );
    return await crypto.subtle.verify(
      { name: 'Ed25519' },
      cryptoKey,
      parsed.globalSignature,
      signedPayload,
    );
  } catch {
    return false;
  }
}

/**
 * 校验并规范化 GitHub `releases/latest` JSON，与 `scripts/sync-release.mjs` 保持同构。
 *
 * @param {any} release
 */
export function parseReleaseMetadata(release) {
  if (!release || typeof release !== 'object') {
    throw new Error('Release payload is not an object');
  }
  const tag = release.tag_name;
  if (
    release.draft !== false ||
    release.prerelease !== false ||
    typeof tag !== 'string' ||
    !/^v\d+\.\d+\.\d+$/.test(tag) ||
    typeof release.published_at !== 'string' ||
    !Number.isFinite(Date.parse(release.published_at)) ||
    !Array.isArray(release.assets)
  ) {
    throw new Error('Expected a published stable Solen release');
  }

  const version = tag.slice(1);
  const prefix = `${GITHUB_DOWNLOAD_PREFIX}${tag}/`;
  const byName = new Map(release.assets.map((item) => [item?.name, item]));

  /** @param {string} name */
  function readAsset(name) {
    const file = byName.get(name);
    if (
      !file ||
      file.state !== 'uploaded' ||
      file.browser_download_url !== prefix + name ||
      !Number.isSafeInteger(file.size) ||
      file.size <= 0 ||
      typeof file.digest !== 'string' ||
      !/^sha256:[0-9a-f]{64}$/.test(file.digest)
    ) {
      throw new Error(`Incomplete or unexpected release asset: ${name}`);
    }
    return {
      name,
      bytes: file.size,
      sha256: file.digest.slice(7),
    };
  }

  const names = {
    macos: `Solen_${version}_aarch64.dmg`,
    windows: `solen_${version}_x64-setup.exe`,
    'windows-portable': `solen_${version}_x64.zip`,
    linux: `solen_${version}_amd64.deb`,
  };

  /** @type {Record<string, { name: string; bytes: number; sha256: string; signature: { name: string; bytes: number; sha256: string } }>} */
  const files = {};
  for (const [platform, name] of Object.entries(names)) {
    const installer = readAsset(name);
    const sig = readAsset(`${name}.minisig`);
    if (sig.bytes > SIGNATURE_MAX_BYTES) {
      throw new Error(`Signature asset exceeds size limit: ${sig.name}`);
    }
    files[platform] = {
      ...installer,
      signature: sig,
    };
  }
  readAsset('SHA256SUMS');

  const publishedAt = new Date(release.published_at).toISOString();
  const date = publishedAt.slice(0, 10);
  return {
    version,
    date,
    published_at: publishedAt,
    files,
  };
}

/**
 * 向上游 GitHub Release 资产发起单跳白名单重定向安全请求。
 *
 * @param {string} url
 * @param {typeof fetch} fetchImpl
 * @param {'GET' | 'HEAD'} [method]
 * @returns {Promise<Response>}
 */
async function fetchVerifiedGithubAsset(url, fetchImpl, method = 'GET') {
  const parsed = new URL(url);
  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname !== 'github.com' ||
    !parsed.pathname.startsWith('/solen-app/solen/releases/download/')
  ) {
    throw new Error(`Untrusted release asset URL: ${url}`);
  }

  const headers = new Headers({
    'User-Agent': 'solen-updates-worker/1.0',
    'Accept-Encoding': 'identity',
  });
  const first = await fetchImpl(url, { method, headers, redirect: 'manual' });
  if (![301, 302, 303, 307, 308].includes(first.status)) {
    return first;
  }

  const location = first.headers.get('location');
  await first.body?.cancel();
  if (!location) {
    throw new Error('Redirect without location header');
  }
  const target = new URL(location, url);
  if (
    target.protocol !== 'https:' ||
    target.port !== '' ||
    target.username !== '' ||
    target.password !== '' ||
    !ALLOWED_REDIRECT_HOSTS.has(target.hostname)
  ) {
    throw new Error(`Blocked untrusted redirect host: ${target.hostname}`);
  }
  const second = await fetchImpl(target.toString(), { method, headers, redirect: 'manual' });
  if ([301, 302, 303, 307, 308].includes(second.status)) {
    await second.body?.cancel();
    throw new Error('Unexpected second redirect');
  }
  return second;
}

/**
 * 解析 `SHA256SUMS` 文本为 `filename -> lowercase sha256 hex` 映射。
 *
 * @param {string} text
 * @returns {Map<string, string>}
 */
export function parseSha256Sums(text) {
  /** @type {Map<string, string>} */
  const map = new Map();
  for (const rawLine of text.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line);
    if (!match) {
      throw new Error(`Invalid SHA256SUMS line: ${line}`);
    }
    const name = match[2].trim();
    if (!name || name.includes('/') || name.includes('\\')) {
      throw new Error(`Unexpected filename in SHA256SUMS: ${name}`);
    }
    map.set(name, match[1].toLowerCase());
  }
  return map;
}

/**
 * 当 GitHub REST API 因共享出口 IP 返回 403/429 限流时，改走 GitHub 官方 Web/静态 Release 通道：
 * 1. `GET github.com/solen-app/solen/releases/latest` (302) 获取最新稳定版标签；
 * 2. 拉取 `SHA256SUMS` 获取全部 4 个平台包的 SHA-256；
 * 3. 对 4 个安装包 `HEAD` 获取精确字节数与发布时间；
 * 4. 拉取全部 4 份 `.minisig` 并使用内置 `update.pub` 执行完全相同的 WebCrypto Ed25519 验签。
 *
 * @param {typeof fetch} fetchImpl
 * @param {string} publicKeyBase64
 */
async function fetchAndVerifyViaWebRelease(fetchImpl, publicKeyBase64) {
  const latestRes = await fetchImpl(GITHUB_WEB_LATEST_RELEASE_URL, {
    method: 'GET',
    headers: { 'User-Agent': 'solen-updates-worker/1.0' },
    redirect: 'manual',
  });
  const location = latestRes.headers.get('location');
  await latestRes.body?.cancel();
  if (![301, 302, 303, 307, 308].includes(latestRes.status) || !location) {
    throw new Error(`GitHub web releases/latest did not redirect (HTTP ${latestRes.status})`);
  }
  const tagUrl = new URL(location, GITHUB_WEB_LATEST_RELEASE_URL);
  if (tagUrl.protocol !== 'https:' || tagUrl.hostname !== 'github.com') {
    throw new Error(`Unexpected web release redirect host: ${tagUrl.hostname}`);
  }
  const tagMatch = /^\/solen-app\/solen\/releases\/tag\/v(\d+\.\d+\.\d+)$/.exec(tagUrl.pathname);
  if (!tagMatch) {
    throw new Error(`Unexpected web release tag path: ${tagUrl.pathname}`);
  }
  const version = tagMatch[1];
  const tag = `v${version}`;
  const prefix = `${GITHUB_DOWNLOAD_PREFIX}${tag}/`;

  const sumsRes = await fetchVerifiedGithubAsset(`${prefix}SHA256SUMS`, fetchImpl, 'GET');
  if (sumsRes.status !== 200) {
    await sumsRes.body?.cancel();
    throw new Error(`Failed to fetch SHA256SUMS: HTTP ${sumsRes.status}`);
  }
  const sumsBytes = await readLimitedBytes(sumsRes, SHA256SUMS_MAX_BYTES);
  const sums = parseSha256Sums(new TextDecoder('utf-8', { fatal: true }).decode(sumsBytes));
  const sumsLastModified = sumsRes.headers.get('last-modified');

  const names = {
    macos: `Solen_${version}_aarch64.dmg`,
    windows: `solen_${version}_x64-setup.exe`,
    'windows-portable': `solen_${version}_x64.zip`,
    linux: `solen_${version}_amd64.deb`,
  };

  /** @type {Record<string, { name: string; bytes: number; sha256: string; signature: { name: string; bytes: number; sha256: string } }>} */
  const files = {};
  let latestTimestampMs = sumsLastModified ? Date.parse(sumsLastModified) : NaN;

  await Promise.all(
    Object.entries(names).map(async ([platform, name]) => {
      const sha256 = sums.get(name);
      if (!sha256) {
        throw new Error(`Missing ${name} in SHA256SUMS`);
      }

      const [headRes, sigRes] = await Promise.all([
        fetchVerifiedGithubAsset(`${prefix}${name}`, fetchImpl, 'HEAD'),
        fetchVerifiedGithubAsset(`${prefix}${name}.minisig`, fetchImpl, 'GET'),
      ]);
      await headRes.body?.cancel();
      if (headRes.status !== 200) {
        await sigRes.body?.cancel();
        throw new Error(`Failed to HEAD ${name}: HTTP ${headRes.status}`);
      }
      const lenRaw = headRes.headers.get('content-length')?.trim() ?? '';
      if (!/^[1-9]\d*$/.test(lenRaw)) {
        await sigRes.body?.cancel();
        throw new Error(`Missing or invalid Content-Length for ${name}`);
      }
      const bytes = Number(lenRaw);
      const lm = headRes.headers.get('last-modified');
      if (lm) {
        const ms = Date.parse(lm);
        if (Number.isFinite(ms) && (!Number.isFinite(latestTimestampMs) || ms > latestTimestampMs)) {
          latestTimestampMs = ms;
        }
      }

      if (sigRes.status !== 200) {
        await sigRes.body?.cancel();
        throw new Error(`Failed to fetch ${name}.minisig: HTTP ${sigRes.status}`);
      }
      const sigBytes = await readLimitedBytes(sigRes, SIGNATURE_MAX_BYTES);
      if (sigBytes.byteLength === 0) {
        throw new Error(`Empty signature payload for ${name}.minisig`);
      }
      const sigText = new TextDecoder('utf-8', { fatal: true }).decode(sigBytes);
      const expectedComment = `solen ${version} ${name}`;
      const ok = await verifyMinisignTrustedComment(sigText, expectedComment, publicKeyBase64);
      if (!ok) {
        throw new Error(`Ed25519 minisign verification failed for ${name}.minisig`);
      }
      const sigSha256 = await sha256Hex(sigBytes);

      files[platform] = {
        name,
        bytes,
        sha256,
        signature: {
          name: `${name}.minisig`,
          bytes: sigBytes.byteLength,
          sha256: sigSha256,
        },
      };
    }),
  );

  const publishedAt = Number.isFinite(latestTimestampMs)
    ? new Date(latestTimestampMs).toISOString()
    : new Date().toISOString();
  const date = publishedAt.slice(0, 10);

  return {
    notModified: /** @type {const} */ (false),
    snapshot: {
      version,
      date,
      published_at: publishedAt,
      files,
    },
    etag: null,
  };
}

/**
 * 从 GitHub 官方 Release API 拉取最新正式版本，并用内置 `update.pub` 校验全部 4 份 `.minisig` 签名与 SHA-256 摘要。
 * 支持携带 `ifNoneMatch` 做条件请求（GitHub 304 不扣减限额）；遇 REST API 403/429 限流时自动回退至 GitHub 官方静态 Release 通道。
 *
 * @param {{ fetchImpl?: typeof fetch; githubToken?: string; publicKeyBase64?: string; ifNoneMatch?: string | null }} [options]
 * @returns {Promise<{ notModified: true; etag: string | null } | { notModified: false; snapshot: ReturnType<typeof parseReleaseMetadata>; etag: string | null }>}
 */
export async function fetchAndVerifyLatestRelease(options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const publicKeyBase64 = options.publicKeyBase64 ?? UPDATE_PUBLIC_KEY;

  const apiHeaders = new Headers({
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'solen-updates-worker/1.0',
  });
  if (options.githubToken) {
    apiHeaders.set('Authorization', `Bearer ${options.githubToken}`);
  }
  if (options.ifNoneMatch) {
    apiHeaders.set('If-None-Match', options.ifNoneMatch);
  }

  const apiRes = await fetchImpl(GITHUB_LATEST_RELEASE_URL, {
    method: 'GET',
    headers: apiHeaders,
    redirect: 'manual',
  });
  const responseEtag = apiRes.headers.get('etag');
  if (apiRes.status === 304) {
    await apiRes.body?.cancel();
    return { notModified: true, etag: responseEtag ?? options.ifNoneMatch ?? null };
  }
  if (apiRes.status === 403 || apiRes.status === 429) {
    await apiRes.body?.cancel();
    return fetchAndVerifyViaWebRelease(fetchImpl, publicKeyBase64);
  }
  if (apiRes.status !== 200) {
    await apiRes.body?.cancel();
    throw new Error(`GitHub releases/latest returned HTTP ${apiRes.status}`);
  }

  const releaseJson = await apiRes.json();
  const snapshot = parseReleaseMetadata(releaseJson);
  const tag = `v${snapshot.version}`;

  const entries = Object.values(snapshot.files);
  await Promise.all(
    entries.map(async (entry) => {
      const sigUrl = `${GITHUB_DOWNLOAD_PREFIX}${tag}/${entry.signature.name}`;
      const sigRes = await fetchVerifiedGithubAsset(sigUrl, fetchImpl);
      if (sigRes.status !== 200) {
        await sigRes.body?.cancel();
        throw new Error(`Failed to fetch ${entry.signature.name}: HTTP ${sigRes.status}`);
      }
      const rawBytes = await readLimitedBytes(sigRes, SIGNATURE_MAX_BYTES);
      if (rawBytes.byteLength === 0 || rawBytes.byteLength !== entry.signature.bytes) {
        throw new Error(`Unexpected signature size for ${entry.signature.name}: ${rawBytes.byteLength}`);
      }
      const actualSha256 = await sha256Hex(rawBytes);
      if (actualSha256 !== entry.signature.sha256) {
        throw new Error(`Signature SHA-256 mismatch for ${entry.signature.name}`);
      }
      const sigText = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes);
      const expectedComment = `solen ${snapshot.version} ${entry.name}`;
      const ok = await verifyMinisignTrustedComment(sigText, expectedComment, publicKeyBase64);
      if (!ok) {
        throw new Error(`Ed25519 minisign verification failed for ${entry.signature.name}`);
      }
    }),
  );

  return { notModified: false, snapshot, etag: responseEtag };
}
