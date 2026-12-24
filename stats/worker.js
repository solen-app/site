import { createRemoteJWKSet, jwtVerify } from 'jose';
import { syncReleases } from './releases.js';
import { report } from './report.js';

async function handle(request, env) {
  const url = new URL(request.url);
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (url.hostname !== 'stats.solenapp.org' || !token) return new Response(null, { status: 403 });
  if (!env.ACCESS_ISSUER || !env.ACCESS_AUD) throw new Error('Missing Access configuration');
  const keys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', env.ACCESS_ISSUER));
  try {
    await jwtVerify(token, keys, {
      algorithms: ['RS256'], audience: env.ACCESS_AUD, issuer: env.ACCESS_ISSUER,
      requiredClaims: ['exp', 'email'],
    });
  } catch (error) {
    if (/^ERR_(JWT_|JWS_|JWKS_NO_MATCHING_KEY|JOSE_ALG_NOT_ALLOWED)/.test(error.code)) {
      return new Response(null, { status: 403 });
    }
    throw error;
  }
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } });
  if (url.pathname !== '/api/report') return env.ASSETS.fetch(request);
  const days = url.searchParams.get('days');
  if (days !== '7' && days !== '30') {
    return Response.json({ error: '统计周期只支持 7 天或 30 天。' }, { status: 400 });
  }
  return Response.json(await report(env, Number(days)));
}

export default {
  async fetch(request, env) {
    let response;
    try {
      response = await handle(request, env);
    } catch (error) {
      console.error('Solen report unavailable', error.name, error.code);
      response = Response.json({ error: '统计服务暂时不可用，请稍后刷新。' }, { status: 503 });
    }
    const result = new Response(response.body, response);
    result.headers.set('Cache-Control', 'private, no-store, no-transform');
    result.headers.set('X-Robots-Tag', 'noindex, nofollow');
    result.headers.set('Referrer-Policy', 'no-referrer');
    result.headers.set('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
    return result;
  },

  async scheduled(_event, env) {
    const db = env.METRICS;
    await db.batch([
      db.prepare("DELETE FROM download_daily WHERE day < date('now', '+8 hours', '-13 months')"),
      db.prepare("DELETE FROM github_snapshots WHERE day < date('now', '+8 hours', '-13 months')"),
    ]);
    await syncReleases(db, new Date(), {
      token: env.GITHUB_TOKEN,
      minIntervalMs: 3 * 3600 * 1000,
    });
  },
};
