/** @param {Request} request @param {string} platform @param {typeof import('../src/data/release.json')} release */
export async function download(request, platform, release) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Use GET or HEAD.', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const asset = Object.entries(release.files).find(([key]) => key === platform)?.[1];
  if (!asset) return new Response('Unknown installer.', { status: 404 });

  const source = `https://github.com/solen-app/solen/releases/download/v${release.version}/${asset.name}`;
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

  const init = { method: request.method, headers, signal: request.signal };
  let upstream;
  try {
    upstream = await fetch(source, init);
    if (headers.has('range') && ifRange !== null && (upstream.status === 206 || upstream.status === 416)) {
      let validators = upstream.headers;
      if (upstream.status === 416) {
        // Unsatisfiable ranges at the release origin carry no representation validators.
        const metadata = await fetch(source, { method: 'HEAD', headers: { 'Accept-Encoding': 'identity' }, signal: request.signal });
        if (metadata.status !== 200) {
          await upstream.body?.cancel();
          return unavailable(source);
        }
        validators = metadata.headers;
      }
      if (!matchesIfRange(ifRange, validators)) {
        await upstream.body?.cancel();
        headers.delete('range');
        upstream = await fetch(source, init);
      }
    }
  } catch (error) {
    if (request.signal?.aborted) throw error;
    return unavailable(source);
  }
  const result = new Headers({ 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  for (const name of ['accept-ranges', 'content-range', 'content-length', 'etag', 'last-modified']) {
    const value = upstream.headers.get(name);
    if (value !== null) result.set(name, value);
  }
  if (upstream.status === 304) return new Response(null, { status: 304, headers: result });
  if (upstream.status === 416) {
    await upstream.body?.cancel();
    result.delete('content-length');
    return new Response(null, { status: 416, headers: result });
  }
  if (![200, 206].includes(upstream.status) ||
      upstream.headers.get('content-type')?.includes('text/html') ||
      (upstream.status === 200 && result.has('content-length') && Number(result.get('content-length')) !== asset.bytes)) {
    await upstream.body?.cancel();
    return unavailable(source);
  }
  result.set('Content-Disposition', `attachment; filename="${asset.name}"`);
  result.set('Content-Type', 'application/octet-stream');
  return new Response(upstream.body, { status: upstream.status, headers: result });
}

/** @param {string} condition @param {Headers} headers */
function matchesIfRange(condition, headers) {
  if (condition.startsWith('"')) return condition === headers.get('etag');
  const modified = headers.get('last-modified');
  const date = headers.get('date');
  return modified !== null && date !== null &&
    Date.parse(condition) === Date.parse(modified) && Date.parse(date) - Date.parse(modified) >= 60_000;
}

/** @param {string} source */
function unavailable(source) {
  return new Response(`Installer temporarily unavailable. Retry the download or use the official release asset:\n${source}\n`, {
    status: 502,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '60' },
  });
}
