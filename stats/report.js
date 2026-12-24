import { releaseReport, syncReleases } from './releases.js';

const ON_DEMAND_COOLDOWN_MS = 60_000;
const syncState = { lastAttemptAt: 0, inFlight: null };

export function resetOnDemandSyncState() {
  syncState.lastAttemptAt = 0;
  syncState.inFlight = null;
}

function formatSyncFailure(error) {
  if (error?.status === 403 || error?.status === 429) {
    const remaining = error.rateLimitRemaining ?? '未知';
    return `按需补采 GitHub 快照失败：上游触发限流（HTTP ${error.status}，x-ratelimit-remaining=${remaining}）。`;
  }
  return `按需补采 GitHub 快照失败：${error?.message || '未知错误'}。`;
}

async function ensureTodaySnapshot(env, today, now, issues, options = {}) {
  const db = env.METRICS;
  const existing = await db.prepare('SELECT 1 AS ok FROM github_snapshots WHERE day = ?1 LIMIT 1')
    .bind(today)
    .first('ok');
  if (existing) return;

  const state = options.syncState ?? syncState;
  const cooldownMs = options.cooldownMs ?? ON_DEMAND_COOLDOWN_MS;
  if (state.inFlight) {
    try {
      await state.inFlight;
    } catch (error) {
      issues.push(formatSyncFailure(error));
    }
    return;
  }

  const nowMs = now.getTime();
  if (state.lastAttemptAt > 0 && nowMs - state.lastAttemptAt < cooldownMs) return;

  state.lastAttemptAt = nowMs;
  const syncImpl = options.syncReleasesImpl ?? syncReleases;
  const task = Promise.resolve().then(() => syncImpl(db, now, {
    token: env.GITHUB_TOKEN,
    fetchImpl: options.githubFetchImpl,
    retryDelaysMs: options.retryDelaysMs,
    timeoutMs: options.timeoutMs,
  }));
  state.inFlight = task;
  try {
    await task;
  } catch (error) {
    console.error('On-demand GitHub release sync failed:', error?.message || error);
    issues.push(formatSyncFailure(error));
  } finally {
    if (state.inFlight === task) state.inFlight = null;
  }
}

const trafficQuery = `query ($acct: String!, $from: Time!, $to: Time!) {
  viewer { accounts(filter: { accountTag: $acct }) {
    byDay: rumPageloadEventsAdaptiveGroups(limit: 1000,
      filter: { datetime_geq: $from, datetime_lt: $to, requestHost: "solenapp.org" }) {
      count sum { visits } dimensions { datetimeHour }
    }
    byPath: rumPageloadEventsAdaptiveGroups(limit: 1000, orderBy: [count_DESC],
      filter: { datetime_geq: $from, datetime_lt: $to, requestHost: "solenapp.org" }) {
      count dimensions { requestPath }
    }
    bySource: rumPageloadEventsAdaptiveGroups(limit: 30, orderBy: [sum_visits_DESC],
      filter: { datetime_geq: $from, datetime_lt: $to, requestHost: "solenapp.org" }) {
      sum { visits } dimensions { refererHost }
    }
  } }
}`;

const dayOf = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' });
const pagePath = /^\/(?:zh\/)?(?:download\/|guide\/|privacy\/|plugins\/(?:develop\/|yt-dlp\/)?|watch\/second-contact\/)?$/;

async function trafficReport(env, start, now, fetchImpl = fetch) {
  const response = await fetchImpl('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.ANALYTICS_READ, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: trafficQuery,
      variables: {
        acct: env.ANALYTICS_ACCOUNT,
        from: new Date(start + 'T00:00:00+08:00').toISOString().slice(0, 19) + 'Z',
        to: now.toISOString().slice(0, 19) + 'Z',
      },
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error('Cloudflare Web Analytics HTTP ' + response.status);
  const { data, errors } = await response.json();
  const account = data?.viewer?.accounts?.[0];
  if (errors?.length || !account) throw new Error('Cloudflare Web Analytics query failed');
  const daily = new Map();
  for (const row of account.byDay) {
    const day = dayOf.format(new Date(row.dimensions.datetimeHour));
    const current = daily.get(day) ?? { day, visits: 0, views: 0 };
    current.visits += row.sum.visits;
    current.views += row.count;
    daily.set(day, current);
  }
  const paths = new Map();
  for (const row of account.byPath) {
    const path = row.dimensions.requestPath.replace(/\/?$/, '/');
    if (pagePath.test(path)) paths.set(path, (paths.get(path) ?? 0) + row.count);
  }
  const sources = account.bySource.filter(row => row.sum.visits > 0).map(row => ({
    host: row.dimensions.refererHost || '直接或未知', visits: row.sum.visits,
  }));
  const pages = Array.from(paths, ([path, views]) => ({ path, views }));
  return { traffic: [...daily.values()], pages, sources };
}

export async function report(env, days, now = new Date(), options = {}) {
  const today = dayOf.format(now);
  const start = dayOf.format(new Date(now.getTime() - (days - 1) * 86400000));
  const db = env.METRICS;
  const issues = [];
  const githubBranch = async () => {
    await ensureTodaySnapshot(env, today, now, issues, options);
    return releaseReport(db, start, today, issues);
  };
  const [traffic, github, tracking, downloads] = await Promise.all([
    trafficReport(env, start, now, options.trafficFetchImpl).catch(error => {
      console.error(error.message);
      issues.push('Cloudflare 访问数据暂时不可用，请稍后刷新。');
      return { traffic: [], pages: [], sources: [] };
    }),
    githubBranch(),
    db.prepare("SELECT date(started_at, '+8 hours') AS day FROM download_tracking WHERE id = 1").first('day'),
    db.prepare(`SELECT day, version, platform, kind, total FROM download_daily
      WHERE day BETWEEN ?1 AND ?2 ORDER BY day`).bind(start, today).all(),
  ]);
  return {
    today, start, updatedAt: now.toISOString(), issues, ...traffic, ...github,
    trackingSince: tracking, downloads: downloads.results,
  };
}
