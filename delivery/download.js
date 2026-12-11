/** @param {Request} request @param {string} platform @param {typeof import('../src/data/release.json')} release */
export async function download(request, platform, release) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Use GET or HEAD.', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const asset = Object.entries(release.files).find(([key]) => key === platform)?.[1];
  if (!asset) return new Response('Unknown installer.', { status: 404 });

  const source = `https://github.com/solen-app/solen/releases/download/v${release.version}/${asset.name}`;
  const headers = new Headers({ 'Accept-Encoding': 'identity' });
  for (const name of ['range', 'if-range', 'if-none-match', 'if-modified-since']) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }

  let upstream;
  try {
    upstream = await fetch(source, { method: request.method, headers, signal: request.signal });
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

/** @param {string} source */
function unavailable(source) {
  return new Response(`Installer temporarily unavailable. Retry the download or use the official release asset:\n${source}\n`, {
    status: 502,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '60' },
  });
}
