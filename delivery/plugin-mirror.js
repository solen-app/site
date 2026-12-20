const UPSTREAM_ORIGIN = 'https://github.com';
const UPSTREAM_PREFIX = '/solen-app/plugins/releases/download/';
const CANONICAL_ORIGIN = 'https://solenapp.org';

const ALLOWED_REDIRECT_HOSTS = new Set([
  'release-assets.githubusercontent.com',
  'objects.githubusercontent.com',
  'github-releases.githubusercontent.com',
]);

const INDEX_ASSETS = new Set([
  'index.json',
  'index-v2.json',
  'index.json.minisig',
  'index-v2.json.minisig',
]);

const PACKAGE_TAG_RE = /^[a-z0-9][a-z0-9_-]*-[a-z0-9][a-z0-9_-]*-[A-Za-z0-9][A-Za-z0-9._-]*$/;
const BYTE_RANGE_RE = /^bytes=(?:\d+-\d*|-\d+)$/i;

const INDEX_CACHE_CONTROL = 'public, max-age=60, s-maxage=300, stale-while-revalidate=600, no-transform';
const PACKAGE_CACHE_CONTROL = 'public, max-age=31536000, s-maxage=31536000, immutable, no-transform';

/**
 * @typedef {{
 *   kind: 'index' | 'package';
 *   asset: string;
 *   canonicalPath: string;
 *   source: string;
 *   contentType: string;
 *   cacheControl: string;
 *   disposition: string | null;
 *   cors: boolean;
 * }} MirrorTarget
 */

/**
 * @typedef {{
 *   match(request: Request): Promise<Response | undefined>;
 *   put(request: Request, response: Response): Promise<void>;
 * }} EdgeCache
 */

/**
 * @typedef {{
 *   fetchImpl?: typeof fetch;
 *   cache?: EdgeCache | null;
 *   waitUntil?: (promise: Promise<unknown>) => void;
 * }} MirrorOptions
 */

/**
 * 校验并解析 `/mirror/plugins/...` 请求目标；任何非白名单路径、查询参数、编码绕过或路径穿越均返回错误响应。
 *
 * @param {string} rawUrl
 * @returns {{ ok: true; target: MirrorTarget } | { ok: false; status: 400 | 404; message: string }}
 */
export function resolveMirrorTarget(rawUrl) {
  const rawPath = extractRawPath(rawUrl);
  if (
    rawPath === null ||
    rawPath.includes('%') ||
    rawPath.includes('\\') ||
    rawPath.includes('..') ||
    rawPath.includes('//') ||
    hasControlChars(rawPath)
  ) {
    return { ok: false, status: 404, message: 'Unknown plugin mirror path.' };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, status: 400, message: 'Invalid request URL.' };
  }

  if (parsed.search !== '' || parsed.hash !== '') {
    return { ok: false, status: 400, message: 'Query parameters are not allowed.' };
  }

  if (parsed.pathname !== rawPath) {
    return { ok: false, status: 404, message: 'Unknown plugin mirror path.' };
  }

  const segments = parsed.pathname.split('/');
  // ['', 'mirror', 'plugins', ...]
  if (segments.length < 4 || segments.length > 5 || segments[0] !== '' || segments[1] !== 'mirror' || segments[2] !== 'plugins') {
    return { ok: false, status: 404, message: 'Unknown plugin mirror path.' };
  }

  // 1. 公开索引及索引签名：支持 `/mirror/plugins/<index-asset>` 与 `/mirror/plugins/index/<index-asset>`
  if (
    (segments.length === 4 && INDEX_ASSETS.has(segments[3])) ||
    (segments.length === 5 && segments[3] === 'index' && INDEX_ASSETS.has(segments[4]))
  ) {
    const asset = segments.length === 4 ? segments[3] : segments[4];
    const source = buildVerifiedUpstreamUrl('index', asset);
    if (source === null) {
      return { ok: false, status: 404, message: 'Unknown plugin mirror path.' };
    }
    return {
      ok: true,
      target: {
        kind: 'index',
        asset,
        canonicalPath: `/mirror/plugins/index/${asset}`,
        source,
        contentType: asset.endsWith('.json') ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
        cacheControl: INDEX_CACHE_CONTROL,
        disposition: null,
        cors: true,
      },
    };
  }

  // 2. 官方插件版本包及签名：严格锁定 `/mirror/plugins/<tag>/<tag>.zip(.minisig)`
  if (segments.length === 5) {
    const tag = segments[3];
    const asset = segments[4];
    if (
      tag !== 'index' &&
      tag.length >= 5 &&
      tag.length <= 200 &&
      PACKAGE_TAG_RE.test(tag) &&
      (asset === `${tag}.zip` || asset === `${tag}.zip.minisig`)
    ) {
      const source = buildVerifiedUpstreamUrl(tag, asset);
      if (source === null) {
        return { ok: false, status: 404, message: 'Unknown plugin mirror path.' };
      }
      return {
        ok: true,
        target: {
          kind: 'package',
          asset,
          canonicalPath: `/mirror/plugins/${tag}/${asset}`,
          source,
          contentType: asset.endsWith('.zip') ? 'application/zip' : 'text/plain; charset=utf-8',
          cacheControl: PACKAGE_CACHE_CONTROL,
          disposition: `attachment; filename="${asset}"`,
          cors: false,
        },
      };
    }
  }

  return { ok: false, status: 404, message: 'Unknown plugin mirror path.' };
}

/**
 * 处理 `/mirror/plugins/*` 只读边缘缓存镜像请求。
 *
 * @param {Request} request
 * @param {MirrorOptions} [options]
 * @returns {Promise<Response>}
 */
export async function mirrorPluginAsset(request, options = {}) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Use GET or HEAD.', {
      status: 405,
      headers: {
        Allow: 'GET, HEAD',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const resolved = resolveMirrorTarget(request.url);
  if (!resolved.ok) {
    return new Response(resolved.message, {
      status: resolved.status,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const { target } = resolved;
  const fetchImpl = options.fetchImpl ?? fetch;
  const cache = options.cache === undefined ? defaultEdgeCache() : options.cache;

  const cacheUrl = `${CANONICAL_ORIGIN}${target.canonicalPath}`;
  const fullCacheKey = new Request(cacheUrl, { method: 'GET' });

  const ifNoneMatch = request.headers.get('if-none-match');
  const ifModifiedSince = request.headers.get('if-modified-since');
  const rawRange = request.headers.get('range');
  const ifRange = request.headers.get('if-range');
  const wantRange =
    request.method === 'GET' &&
    rawRange !== null &&
    BYTE_RANGE_RE.test(rawRange) &&
    !ifRange?.startsWith('W/');

  if (cache !== null) {
    const cachedResponse = await matchEdgeCache(cache, fullCacheKey, cacheUrl, {
      method: request.method,
      ifNoneMatch,
      ifModifiedSince,
      rawRange: wantRange ? rawRange : null,
      ifRange: wantRange ? ifRange : null,
      cors: target.cors,
    });
    if (cachedResponse !== null) {
      return cachedResponse;
    }
  }

  const upstreamHeaders = new Headers({ 'Accept-Encoding': 'identity' });
  if (ifNoneMatch !== null) upstreamHeaders.set('if-none-match', ifNoneMatch);
  else if (ifModifiedSince !== null) upstreamHeaders.set('if-modified-since', ifModifiedSince);
  if (wantRange && rawRange !== null) {
    upstreamHeaders.set('range', rawRange);
  }

  /** @type {RequestInit} */
  const init = { method: request.method, headers: upstreamHeaders, signal: request.signal };
  /** @type {Response | null} */
  let upstream = null;
  try {
    upstream = await fetchUpstreamAsset(target.source, init, fetchImpl);
    if (upstream === null) {
      return unavailable(target.source, target.cors);
    }
    if (upstreamHeaders.has('range') && ifRange !== null && (upstream.status === 206 || upstream.status === 416)) {
      let validators = upstream.headers;
      if (upstream.status === 416) {
        const metadata = await fetchUpstreamAsset(
          target.source,
          { method: 'HEAD', headers: new Headers({ 'Accept-Encoding': 'identity' }), signal: request.signal },
          fetchImpl,
        );
        if (metadata === null || metadata.status !== 200) {
          await metadata?.body?.cancel();
          await upstream.body?.cancel();
          return unavailable(target.source, target.cors);
        }
        validators = metadata.headers;
        await metadata.body?.cancel();
      }
      if (!matchesIfRange(ifRange, validators)) {
        await upstream.body?.cancel();
        upstream = null;
        upstreamHeaders.delete('range');
        upstream = await fetchUpstreamAsset(target.source, init, fetchImpl);
        if (upstream === null) {
          return unavailable(target.source, target.cors);
        }
      }
    }
  } catch (error) {
    await upstream?.body?.cancel();
    if (request.signal?.aborted) throw error;
    return unavailable(target.source, target.cors);
  }

  if (upstream.status === 404) {
    await upstream.body?.cancel();
    return new Response('Official plugin asset not found.', {
      status: 404,
      headers: baseErrorHeaders(target.cors),
    });
  }

  if (upstream.status === 304) {
    await upstream.body?.cancel();
    return new Response(null, {
      status: 304,
      headers: buildNotModifiedHeaders(target, upstream.headers, 'MISS'),
    });
  }

  if (upstream.status === 416) {
    await upstream.body?.cancel();
    return new Response(null, {
      status: 416,
      headers: buildRangeErrorHeaders(upstream.headers, target.cors, 'MISS'),
    });
  }

  if (
    (upstream.status !== 200 && upstream.status !== 206) ||
    isUnexpectedHtmlPayload(upstream.headers) ||
    (upstream.status === 200 && !hasPositiveContentLength(upstream.headers)) ||
    (upstream.status === 206 && !upstream.headers.has('content-range'))
  ) {
    await upstream.body?.cancel();
    return unavailable(target.source, target.cors);
  }

  const headers = buildSuccessHeaders(target, upstream.headers, 'MISS');
  const response = new Response(request.method === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    headers,
  });
  if (request.method === 'HEAD') {
    await upstream.body?.cancel();
  }

  if (
    cache !== null &&
    request.method === 'GET' &&
    upstream.status === 200 &&
    !upstreamHeaders.has('range') &&
    hasPositiveContentLength(headers)
  ) {
    const cacheCopy = response.clone();
    cacheCopy.headers.delete('X-Solen-Cache');
    const putPromise = cache.put(fullCacheKey, cacheCopy);
    if (options.waitUntil) {
      options.waitUntil(putPromise);
    } else {
      await putPromise;
    }
  }

  return response;
}

/**
 * @param {string} rawUrl
 * @returns {string | null}
 */
function extractRawPath(rawUrl) {
  const schemeIdx = rawUrl.indexOf('://');
  if (schemeIdx <= 0) return null;
  const pathStart = rawUrl.indexOf('/', schemeIdx + 3);
  if (pathStart < 0) return '/';
  const queryIdx = rawUrl.indexOf('?', pathStart);
  const hashIdx = rawUrl.indexOf('#', pathStart);
  let end = rawUrl.length;
  if (queryIdx >= 0 && queryIdx < end) end = queryIdx;
  if (hashIdx >= 0 && hashIdx < end) end = hashIdx;
  return rawUrl.slice(pathStart, end);
}

/** @param {string} value */
function hasControlChars(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * @param {string} tag
 * @param {string} asset
 * @returns {string | null}
 */
function buildVerifiedUpstreamUrl(tag, asset) {
  const candidate = new URL(`${UPSTREAM_ORIGIN}${UPSTREAM_PREFIX}${tag}/${asset}`);
  if (
    candidate.protocol !== 'https:' ||
    candidate.hostname !== 'github.com' ||
    candidate.port !== '' ||
    candidate.username !== '' ||
    candidate.password !== '' ||
    candidate.search !== '' ||
    candidate.hash !== '' ||
    candidate.pathname !== `${UPSTREAM_PREFIX}${tag}/${asset}`
  ) {
    return null;
  }
  return candidate.toString();
}

/**
 * 向上游 `github.com/solen-app/plugins` 发起只读请求，最多允许单跳重定向至 GitHub 官方资产域名白名单。
 *
 * @param {string} source
 * @param {RequestInit} init
 * @param {typeof fetch} fetchImpl
 * @returns {Promise<Response | null>}
 */
async function fetchUpstreamAsset(source, init, fetchImpl) {
  const first = await fetchImpl(source, { ...init, redirect: 'manual' });
  if (!isRedirectStatus(first.status)) {
    return first;
  }

  const location = first.headers.get('location');
  await first.body?.cancel();
  if (!location) return null;

  let redirectTarget;
  try {
    redirectTarget = new URL(location, source);
  } catch {
    return null;
  }

  if (
    redirectTarget.protocol !== 'https:' ||
    redirectTarget.port !== '' ||
    redirectTarget.username !== '' ||
    redirectTarget.password !== '' ||
    !ALLOWED_REDIRECT_HOSTS.has(redirectTarget.hostname)
  ) {
    return null;
  }

  const second = await fetchImpl(redirectTarget.toString(), { ...init, redirect: 'manual' });
  if (isRedirectStatus(second.status)) {
    await second.body?.cancel();
    return null;
  }
  return second;
}

/** @param {number} status */
function isRedirectStatus(status) {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

/**
 * @param {EdgeCache} cache
 * @param {Request} fullCacheKey
 * @param {string} cacheUrl
 * @param {{
 *   method: string;
 *   ifNoneMatch: string | null;
 *   ifModifiedSince: string | null;
 *   rawRange: string | null;
 *   ifRange: string | null;
 *   cors: boolean;
 * }} opts
 * @returns {Promise<Response | null>}
 */
async function matchEdgeCache(cache, fullCacheKey, cacheUrl, opts) {
  const hit = await cache.match(fullCacheKey);
  if (!hit) return null;

  // RFC 9110 §13.2.2：条件验证器（If-None-Match 优先于 If-Modified-Since）先于 Range 求值
  const cachedEtag = hit.headers.get('etag');
  if (opts.ifNoneMatch !== null) {
    if (cachedEtag !== null && matchesIfNoneMatch(opts.ifNoneMatch, cachedEtag)) {
      const headers = sanitizeCachedNotModifiedHeaders(hit.headers);
      await hit.body?.cancel();
      return new Response(null, { status: 304, headers });
    }
  } else if (opts.ifModifiedSince !== null) {
    const cachedLastModified = hit.headers.get('last-modified');
    if (cachedLastModified !== null && isNotModifiedSince(opts.ifModifiedSince, cachedLastModified)) {
      const headers = sanitizeCachedNotModifiedHeaders(hit.headers);
      await hit.body?.cancel();
      return new Response(null, { status: 304, headers });
    }
  }

  if (opts.rawRange !== null) {
    if (opts.ifRange !== null && !matchesIfRange(opts.ifRange, hit.headers)) {
      return withCacheHeader(hit, 'HIT');
    }
    await hit.body?.cancel();
    const rangeReq = new Request(cacheUrl, {
      method: 'GET',
      headers: { Range: opts.rawRange },
    });
    const rangedHit = await cache.match(rangeReq);
    if (!rangedHit) return null;
    if (rangedHit.status === 416) {
      await rangedHit.body?.cancel();
      return new Response(null, {
        status: 416,
        headers: buildRangeErrorHeaders(rangedHit.headers, opts.cors, 'HIT'),
      });
    }
    return withCacheHeader(rangedHit, 'HIT');
  }

  if (opts.method === 'HEAD') {
    const headers = new Headers(hit.headers);
    headers.set('X-Solen-Cache', 'HIT');
    await hit.body?.cancel();
    return new Response(null, { status: 200, headers });
  }

  return withCacheHeader(hit, 'HIT');
}

/** @param {Headers} cachedHeaders */
function sanitizeCachedNotModifiedHeaders(cachedHeaders) {
  const headers = new Headers(cachedHeaders);
  headers.delete('content-length');
  headers.delete('content-range');
  headers.delete('content-disposition');
  headers.set('X-Solen-Cache', 'HIT');
  return headers;
}

/**
 * @param {MirrorTarget} target
 * @param {Headers} upstreamHeaders
 * @param {'HIT' | 'MISS'} cacheStatus
 */
function buildNotModifiedHeaders(target, upstreamHeaders, cacheStatus) {
  const result = new Headers({
    'Cache-Control': target.cacheControl,
    'X-Content-Type-Options': 'nosniff',
    'X-Solen-Cache': cacheStatus,
  });
  for (const name of ['etag', 'last-modified', 'date']) {
    const value = upstreamHeaders.get(name);
    if (value !== null) result.set(name, value);
  }
  if (target.cors) {
    result.set('Access-Control-Allow-Origin', '*');
  }
  return result;
}

/**
 * @param {Headers} sourceHeaders
 * @param {boolean} cors
 * @param {'HIT' | 'MISS'} cacheStatus
 */
function buildRangeErrorHeaders(sourceHeaders, cors, cacheStatus) {
  const result = new Headers({
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Solen-Cache': cacheStatus,
  });
  for (const name of ['accept-ranges', 'content-range', 'etag', 'last-modified', 'date']) {
    const value = sourceHeaders.get(name);
    if (value !== null) result.set(name, value);
  }
  if (cors) {
    result.set('Access-Control-Allow-Origin', '*');
  }
  return result;
}

/**
 * @param {Response} response
 * @param {'HIT' | 'MISS'} cacheStatus
 */
function withCacheHeader(response, cacheStatus) {
  const headers = new Headers(response.headers);
  headers.set('X-Solen-Cache', cacheStatus);
  return new Response(response.body, { status: response.status, headers });
}

/**
 * @param {MirrorTarget} target
 * @param {Headers} upstreamHeaders
 * @param {'HIT' | 'MISS'} cacheStatus
 */
function buildSuccessHeaders(target, upstreamHeaders, cacheStatus) {
  const result = new Headers({
    'Cache-Control': target.cacheControl,
    'Content-Type': target.contentType,
    'X-Content-Type-Options': 'nosniff',
    'X-Solen-Cache': cacheStatus,
  });
  for (const name of ['accept-ranges', 'content-range', 'content-length', 'etag', 'last-modified', 'date']) {
    const value = upstreamHeaders.get(name);
    if (value !== null) result.set(name, value);
  }
  if (!result.has('accept-ranges')) {
    result.set('Accept-Ranges', 'bytes');
  }
  if (target.disposition !== null) {
    result.set('Content-Disposition', target.disposition);
  }
  if (target.cors) {
    result.set('Access-Control-Allow-Origin', '*');
  }
  return result;
}

/** @param {Headers} headers */
function isUnexpectedHtmlPayload(headers) {
  const contentType = headers.get('content-type') ?? '';
  return contentType.toLowerCase().includes('text/html');
}

/** @param {Headers} headers */
function hasPositiveContentLength(headers) {
  const raw = headers.get('content-length');
  return raw !== null && /^[1-9]\d*$/.test(raw.trim());
}

/**
 * @param {string} ifModifiedSince
 * @param {string} lastModified
 */
function isNotModifiedSince(ifModifiedSince, lastModified) {
  const sinceMs = Date.parse(ifModifiedSince);
  const modifiedMs = Date.parse(lastModified);
  if (Number.isNaN(sinceMs) || Number.isNaN(modifiedMs)) return false;
  return Math.floor(modifiedMs / 1000) <= Math.floor(sinceMs / 1000);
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
    .map((token) => token.trim().replace(/^W\//, ''))
    .includes(cleanTarget);
}

/**
 * @param {string} condition
 * @param {Headers} headers
 */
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

/** @param {boolean} cors */
function baseErrorHeaders(cors) {
  /** @type {Record<string, string>} */
  const headers = {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  if (cors) headers['Access-Control-Allow-Origin'] = '*';
  return headers;
}

/**
 * @param {string} source
 * @param {boolean} cors
 */
function unavailable(source, cors) {
  /** @type {Record<string, string>} */
  const headers = {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'Retry-After': '30',
    'X-Content-Type-Options': 'nosniff',
  };
  if (cors) headers['Access-Control-Allow-Origin'] = '*';
  return new Response(
    `Official plugin mirror temporarily unavailable. Retry or fetch directly from the official release asset:\n${source}\n`,
    { status: 502, headers },
  );
}

/** @returns {EdgeCache | null} */
function defaultEdgeCache() {
  const storage = /** @type {{ default?: EdgeCache } | undefined} */ (
    /** @type {unknown} */ (globalThis.caches)
  );
  return storage?.default ?? null;
}
