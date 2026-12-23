const ALLOWED_REDIRECT_HOSTS = new Set([
  'release-assets.githubusercontent.com',
  'objects.githubusercontent.com',
  'github-releases.githubusercontent.com',
]);

/**
 * 严格按当前已发布 `release.json` 白名单解析 `/dl/<param>` 下载目标。
 * 支持：
 * - `<platform>`（如 `macos`、`windows`、`windows-portable`、`linux`）
 * - `<platform>.minisig`（如 `macos.minisig`）
 * - 精确匹配当前版本白名单资产文件名（如 `Solen_0.7.9_aarch64.dmg` 与 `Solen_0.7.9_aarch64.dmg.minisig`）
 * 任何不在当前正式发布白名单中的路径或路径穿越均返回 `null`，绝不成为开放代理。
 *
 * @param {string} param
 * @param {any} release
 * @returns {{
 *   platform: string;
 *   kind: 'installer' | 'signature';
 *   name: string;
 *   bytes: number | null;
 *   source: string;
 *   contentType: string;
 * } | null}
 */
export function resolveDownloadTarget(param, release) {
  if (
    typeof param !== 'string' ||
    param.length === 0 ||
    param.includes('/') ||
    param.includes('\\') ||
    param.includes('..') ||
    param.includes('%')
  ) {
    return null;
  }

  const version = release?.version;
  const files = release?.files;
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version) || !files || typeof files !== 'object') {
    return null;
  }

  const prefix = `https://github.com/solen-app/solen/releases/download/v${version}/`;
  for (const [platform, asset] of Object.entries(files)) {
    if (!asset || typeof asset.name !== 'string') continue;
    const sigName = `${asset.name}.minisig`;
    const sigBytes = Number.isSafeInteger(asset.signature?.bytes) && asset.signature.bytes > 0
      ? asset.signature.bytes
      : null;

    if (param === platform || param === asset.name) {
      return {
        platform,
        kind: 'installer',
        name: asset.name,
        bytes: Number.isSafeInteger(asset.bytes) && asset.bytes > 0 ? asset.bytes : null,
        source: `${prefix}${asset.name}`,
        contentType: 'application/octet-stream',
      };
    }

    if (param === `${platform}.minisig` || param === sigName) {
      return {
        platform,
        kind: 'signature',
        name: sigName,
        bytes: sigBytes,
        source: `${prefix}${sigName}`,
        contentType: 'text/plain; charset=utf-8',
      };
    }
  }

  return null;
}

/**
 * 向上游 `github.com/solen-app/solen` 发起单跳重定向白名单安全请求。
 *
 * @param {string} source
 * @param {RequestInit} init
 * @param {typeof fetch} fetchImpl
 * @returns {Promise<Response | null>}
 */
async function fetchUpstream(source, init, fetchImpl) {
  const first = await fetchImpl(source, { ...init, redirect: 'manual' });
  if (![301, 302, 303, 307, 308].includes(first.status)) {
    return first;
  }
  const location = first.headers.get('location');
  await first.body?.cancel();
  if (!location) return null;

  let target;
  try {
    target = new URL(location, source);
  } catch {
    return null;
  }
  if (
    target.protocol !== 'https:' ||
    target.port !== '' ||
    target.username !== '' ||
    target.password !== '' ||
    !ALLOWED_REDIRECT_HOSTS.has(target.hostname)
  ) {
    return null;
  }
  const second = await fetchImpl(target.toString(), { ...init, redirect: 'manual' });
  if ([301, 302, 303, 307, 308].includes(second.status)) {
    await second.body?.cancel();
    return null;
  }
  return second;
}

/**
 * @param {Request} request
 * @param {string} platform
 * @param {any} release
 * @param {{ fetchImpl?: typeof fetch }} [options]
 */
export async function download(request, platform, release, options = {}) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Use GET or HEAD.', {
      status: 405,
      headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    });
  }
  const target = resolveDownloadTarget(platform, release);
  if (!target) {
    return new Response('Unknown installer.', {
      status: 404,
      headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    });
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const source = target.source;
  const headers = new Headers({ 'Accept-Encoding': 'identity' });
  const ifNoneMatch = request.headers.get('if-none-match');
  const ifModifiedSince = request.headers.get('if-modified-since');
  if (ifNoneMatch !== null) headers.set('if-none-match', ifNoneMatch);
  else if (ifModifiedSince !== null) headers.set('if-modified-since', ifModifiedSince);
  const range = request.headers.get('range');
  const ifRange = request.headers.get('if-range');
  if (request.method === 'GET' && range && /^bytes=(?:\d+-\d*|-\d+)$/i.test(range) && !ifRange?.startsWith('W/')) {
    headers.set('range', range);
  }

  /** @type {RequestInit} */
  const init = { method: request.method, headers, signal: request.signal };
  /** @type {Response | null} */
  let upstream = null;
  try {
    upstream = await fetchUpstream(source, init, fetchImpl);
    if (!upstream) return unavailable(source);
    if (headers.has('range') && ifRange !== null && (upstream.status === 206 || upstream.status === 416)) {
      let validators = upstream.headers;
      if (upstream.status === 416) {
        // Unsatisfiable ranges at the release origin carry no representation validators.
        const metadata = await fetchUpstream(
          source,
          { method: 'HEAD', headers: { 'Accept-Encoding': 'identity' }, signal: request.signal },
          fetchImpl,
        );
        if (!metadata || metadata.status !== 200) {
          await metadata?.body?.cancel();
          await upstream.body?.cancel();
          return unavailable(source);
        }
        validators = metadata.headers;
        await metadata.body?.cancel();
      }
      if (!matchesIfRange(ifRange, validators)) {
        await upstream.body?.cancel();
        headers.delete('range');
        upstream = await fetchUpstream(source, init, fetchImpl);
        if (!upstream) return unavailable(source);
      }
    }
  } catch (error) {
    await upstream?.body?.cancel();
    if (request.signal?.aborted) throw error;
    return unavailable(source);
  }
  const result = new Headers({ 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  for (const name of ['accept-ranges', 'content-range', 'content-length', 'etag', 'last-modified']) {
    const value = upstream.headers.get(name);
    if (value !== null) result.set(name, value);
  }
  if (upstream.status === 304) {
    await upstream.body?.cancel();
    return new Response(null, { status: 304, headers: result });
  }
  if (upstream.status === 416) {
    await upstream.body?.cancel();
    result.delete('content-length');
    return new Response(null, { status: 416, headers: result });
  }
  if (
    ![200, 206].includes(upstream.status) ||
    (upstream.headers.get('content-type') ?? '').toLowerCase().includes('text/html') ||
    (upstream.status === 200 &&
      target.bytes !== null &&
      result.has('content-length') &&
      Number(result.get('content-length')) !== target.bytes)
  ) {
    await upstream.body?.cancel();
    return unavailable(source);
  }
  result.set('Content-Disposition', `attachment; filename="${target.name}"`);
  result.set('Content-Type', target.contentType);
  if (request.method === 'HEAD') {
    await upstream.body?.cancel();
    return new Response(null, { status: upstream.status, headers: result });
  }
  return new Response(upstream.body, { status: upstream.status, headers: result });
}

/** @param {string} condition @param {Headers} headers */
function matchesIfRange(condition, headers) {
  if (condition.startsWith('"')) return condition === headers.get('etag');
  const modified = headers.get('last-modified');
  const date = headers.get('date');
  return (
    modified !== null &&
    date !== null &&
    Date.parse(condition) === Date.parse(modified) &&
    Date.parse(date) - Date.parse(modified) >= 60_000
  );
}

/** @param {string} source */
function unavailable(source) {
  return new Response(`Installer temporarily unavailable. Retry the download or use the official release asset:\n${source}\n`, {
    status: 502,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '60' },
  });
}
