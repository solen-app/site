import { download, resolveDownloadTarget } from '../../delivery/download.js';
import release from '../../dist/release.json';

export async function onRequest({ request, params, env, waitUntil }) {
  const target = resolveDownloadTarget(params.platform, release);
  const response = await download(request, params.platform, release);
  if (
    target?.kind === 'installer' &&
    request.method === 'GET' &&
    new URL(request.url).hostname === 'solenapp.org'
  ) {
    const kind = downloadKind(request, response);
    if (kind) waitUntil(recordDownload(env.METRICS, target.platform, kind));
  }
  return response;
}

function downloadKind(request, response) {
  // 即使上游忽略 Range，也排除明确的单字节探测。按十进制字符串比较，避免长整数丢失精度。
  const range = /^bytes=(\d*)-(\d+)$/i.exec(request.headers.get('range') ?? '');
  if (range) {
    const first = range[1].replace(/^0+(?=\d)/, '');
    const last = range[2].replace(/^0+(?=\d)/, '');
    if (first === last || (!first && last === '1')) return null;
  }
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
