import { download } from '../../delivery/download.js';
import release from '../../dist/release.json';

export async function onRequest({ request, params, env, waitUntil }) {
  const response = await download(request, params.platform, release);
  if (request.method === 'GET' && new URL(request.url).hostname === 'solenapp.org') {
    const kind = downloadKind(request, response);
    if (kind) waitUntil(recordDownload(env.METRICS, params.platform, kind));
  }
  return response;
}

function downloadKind(request, response) {
  // Exclude explicit one-byte probes even when the origin ignores Range.
  if (/^bytes=(?:(\d+)-\1|-1)$/i.test(request.headers.get('range') ?? '')) return null;
  if (response.status === 200) return 'start';
  if (response.status === 206) {
    return /^bytes 0+-/i.test(response.headers.get('content-range') ?? '') ? 'start' : 'partial';
  }
  if (response.status === 416) return 'range_error';
  if (response.status >= 500) return 'failed';
  return null;
}

async function recordDownload(db, platform, kind) {
  try {
    if (!db) throw new Error('Missing METRICS binding for download statistics.');
    await db.prepare(`
      INSERT INTO download_daily (day, version, platform, kind, total)
      VALUES (date('now', '+8 hours'), ?1, ?2, ?3, 1)
      ON CONFLICT(day, version, platform, kind) DO UPDATE SET total = total + 1
    `).bind(release.version, platform, kind).run();
  } catch (error) {
    console.error('Failed to record download statistics.');
    throw error;
  }
}
