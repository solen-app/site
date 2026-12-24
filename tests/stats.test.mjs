import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { installerNames, releaseReport, syncReleases } from '../stats/releases.js';
import { report, resetOnDemandSyncState } from '../stats/report.js';

function makeRelease(version, publishedAt = '2026-12-23T08:00:00Z', baseId = 1000) {
  const names = installerNames(version);
  let id = baseId;
  const assets = Object.values(names).map(name => ({
    id: id++,
    name,
    state: 'uploaded',
    download_count: 10 + (id % 7),
    created_at: publishedAt,
  }));
  return {
    tag_name: `v${version}`,
    draft: false,
    prerelease: false,
    published_at: publishedAt,
    assets,
  };
}

function createMemoryMetricsDb(initialSnapshots = []) {
  const snapshots = initialSnapshots.map(row => ({ ...row }));
  const trackingSince = '2026-12-10';
  const downloadDaily = [];

  function runStatement(sql, params) {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    if (normalized.startsWith('SELECT max(observed_at) AS observed_at FROM github_snapshots WHERE day = ?1')) {
      const [day] = params;
      const matched = snapshots.filter(row => row.day === day).map(row => row.observed_at).sort();
      return { first: col => (col === 'observed_at' ? matched.at(-1) ?? null : null) };
    }

    if (normalized.startsWith('SELECT 1 AS ok FROM github_snapshots WHERE day = ?1 LIMIT 1')) {
      const [day] = params;
      const found = snapshots.some(row => row.day === day);
      return { first: () => (found ? 1 : null) };
    }

    if (normalized.startsWith('DELETE FROM github_snapshots WHERE day = ? AND observed_at <= ?')) {
      const [day, observedAt] = params;
      let changes = 0;
      for (let i = snapshots.length - 1; i >= 0; i--) {
        if (snapshots[i].day === day && snapshots[i].observed_at <= observedAt) {
          snapshots.splice(i, 1);
          changes++;
        }
      }
      return { meta: { changes } };
    }

    if (normalized.startsWith('INSERT INTO github_snapshots')) {
      const [day, asset_id, version, platform, name, downloads, observed_at, created_at] = params;
      const hasNewer = snapshots.some(row => row.day === day && row.observed_at > observed_at);
      if (hasNewer) return { meta: { changes: 0 } };
      snapshots.push({ day, asset_id, version, platform, name, downloads, observed_at, created_at });
      return { meta: { changes: 1 } };
    }

    if (normalized.startsWith('SELECT day, observed_at, version, platform, asset_id, downloads, created_at FROM github_snapshots')) {
      const [start, today] = params;
      const maxBeforeToday = snapshots
        .filter(row => row.day <= today)
        .map(row => row.day)
        .sort()
        .at(-1);
      if (!maxBeforeToday) return { all: async () => ({ results: [] }) };
      const lower = start < maxBeforeToday ? start : maxBeforeToday;
      const results = snapshots
        .filter(row => row.day >= lower && row.day <= today)
        .sort((a, b) => a.day.localeCompare(b.day))
        .map(row => ({ ...row }));
      return { all: async () => ({ results }) };
    }

    if (normalized.startsWith("SELECT date(started_at, '+8 hours') AS day FROM download_tracking")) {
      return { first: () => trackingSince };
    }

    if (normalized.startsWith('SELECT day, version, platform, kind, total FROM download_daily')) {
      return { all: async () => ({ results: [...downloadDaily] }) };
    }

    throw new Error(`Unhandled SQL in test stub: ${normalized}`);
  }

  return {
    snapshots,
    prepare(sql) {
      function makeBound(params) {
        return {
          bind(...next) {
            return makeBound(next);
          },
          async first(col) {
            return runStatement(sql, params).first(col);
          },
          async all() {
            return runStatement(sql, params).all();
          },
          _exec() {
            return runStatement(sql, params);
          },
        };
      }
      return makeBound([]);
    },
    async batch(statements) {
      return statements.map(stmt => stmt._exec());
    },
  };
}

describe('installerNames version matrix', () => {
  it('maps legacy 0.5.x, 0.6.0, 0.7.9, and 0.7.10+ multi-arch assets accurately', () => {
    assert.deepEqual(installerNames('0.5.1'), {
      macos: 'hs-dlx_0.5.1_aarch64.dmg',
      windows: 'hs-dlx_0.5.1_x64-setup.exe',
      linux: 'hs-dlx_0.5.1_amd64.deb',
    });

    assert.deepEqual(installerNames('0.6.0'), {
      macos: 'Solen_0.6.0_aarch64.dmg',
      windows: 'solen_0.6.0_x64-setup.exe',
      linux: 'solen_0.6.0_amd64.deb',
    });

    assert.deepEqual(installerNames('0.7.9'), {
      macos: 'Solen_0.7.9_aarch64.dmg',
      windows: 'solen_0.7.9_x64-setup.exe',
      'windows-portable': 'solen_0.7.9_x64.zip',
      linux: 'solen_0.7.9_amd64.deb',
    });

    assert.deepEqual(installerNames('0.7.10'), {
      macos: 'Solen_0.7.10_aarch64.dmg',
      windows: 'solen_0.7.10_x64-setup.exe',
      'windows-portable': 'solen_0.7.10_x64.zip',
      'windows-arm64': 'solen_0.7.10_arm64-setup.exe',
      'windows-arm64-portable': 'solen_0.7.10_arm64.zip',
      linux: 'solen_0.7.10_amd64.deb',
      'linux-arm64': 'solen_0.7.10_arm64.deb',
      'linux-rpm': 'solen_0.7.10_x86_64.rpm',
      'linux-arm64-rpm': 'solen_0.7.10_aarch64.rpm',
      'linux-flatpak': 'solen_0.7.10_x86_64.flatpak',
      'linux-arm64-flatpak': 'solen_0.7.10_aarch64.flatpak',
    });

    assert.equal(Object.keys(installerNames('0.7.11')).length, 11);
    assert.equal(Object.keys(installerNames('0.8.0')).length, 11);
  });
});

describe('syncReleases auth, retry, throttling, and rate-limit diagnostics', () => {
  it('sends GitHub API version and optional Bearer token, retries transient 5xx, and persists all assets', async () => {
    const db = createMemoryMetricsDb();
    let calls = 0;
    const seenHeaders = [];
    const releases = [
      makeRelease('0.7.11', '2026-12-23T12:00:00Z', 2000),
      makeRelease('0.7.9', '2026-12-20T12:00:00Z', 1500),
    ];

    const written = await syncReleases(db, new Date('2026-12-24T01:00:00Z'), {
      token: 'ghp_test_token',
      retryDelaysMs: [0, 0],
      fetchImpl: async (_url, init) => {
        calls++;
        seenHeaders.push(init.headers);
        if (calls === 1) {
          return new Response('upstream error', { status: 502, headers: { 'x-ratelimit-remaining': '4999' } });
        }
        return new Response(JSON.stringify(releases), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      },
    });

    assert.equal(calls, 2);
    assert.equal(written, 15);
    assert.equal(seenHeaders[0].Authorization, 'Bearer ghp_test_token');
    assert.equal(seenHeaders[0]['X-GitHub-Api-Version'], '2022-11-28');
    assert.equal(db.snapshots.length, 15);
    assert.ok(db.snapshots.some(row => row.version === '0.7.11' && row.platform === 'linux-arm64-flatpak'));
  });

  it('skips upstream fetch when a fresh same-day snapshot exists within minIntervalMs', async () => {
    const db = createMemoryMetricsDb([
      {
        day: '2026-12-24',
        asset_id: 1,
        version: '0.7.11',
        platform: 'macos',
        name: 'Solen_0.7.11_aarch64.dmg',
        downloads: 42,
        observed_at: '2026-12-24T00:30:00.000Z',
        created_at: '2026-12-23T12:00:00.000Z',
      },
    ]);
    let fetched = false;
    const written = await syncReleases(db, new Date('2026-12-24T02:00:00.000Z'), {
      minIntervalMs: 3 * 3600 * 1000,
      fetchImpl: async () => {
        fetched = true;
        throw new Error('should not fetch');
      },
    });
    assert.equal(written, 0);
    assert.equal(fetched, false);
  });

  it('fails fast on 403 rate limit with status and x-ratelimit-remaining details', async () => {
    const db = createMemoryMetricsDb();
    let calls = 0;
    await assert.rejects(
      syncReleases(db, new Date('2026-12-24T01:00:00Z'), {
        retryDelaysMs: [0, 0],
        fetchImpl: async () => {
          calls++;
          return new Response('rate limit exceeded', {
            status: 403,
            headers: { 'x-ratelimit-remaining': '0' },
          });
        },
      }),
      error => {
        assert.equal(error.status, 403);
        assert.equal(error.rateLimitRemaining, '0');
        assert.match(error.message, /HTTP 403/);
        assert.match(error.message, /x-ratelimit-remaining=0/);
        return true;
      },
    );
    assert.equal(calls, 1);
  });
});

describe('releaseReport gap handling and on-demand report backfill', () => {
  it('computes deltas across snapshot gaps and reports gap notice', async () => {
    const db = createMemoryMetricsDb([
      {
        day: '2026-12-18',
        asset_id: 101,
        version: '0.7.9',
        platform: 'macos',
        name: 'Solen_0.7.9_aarch64.dmg',
        downloads: 100,
        observed_at: '2026-12-18T16:17:00.000Z',
        created_at: '2026-12-17T08:00:00.000Z',
      },
      {
        day: '2026-12-24',
        asset_id: 101,
        version: '0.7.9',
        platform: 'macos',
        name: 'Solen_0.7.9_aarch64.dmg',
        downloads: 145,
        observed_at: '2026-12-24T01:00:00.000Z',
        created_at: '2026-12-17T08:00:00.000Z',
      },
    ]);
    const issues = [];
    const result = await releaseReport(db, '2026-12-18', '2026-12-24', issues);
    assert.equal(result.releases.length, 1);
    assert.equal(result.releases[0].downloads, 145);
    assert.equal(result.releases[0].delta, 45);
    assert.ok(issues.some(msg => msg.includes('中间有日期缺少 GitHub 快照')));
  });

  it('backfills missing today snapshot on demand during report() and returns fresh totals', async () => {
    resetOnDemandSyncState();
    const db = createMemoryMetricsDb([
      {
        day: '2026-12-18',
        asset_id: 2000,
        version: '0.7.11',
        platform: 'macos',
        name: 'Solen_0.7.11_aarch64.dmg',
        downloads: 5,
        observed_at: '2026-12-18T16:17:00.000Z',
        created_at: '2026-12-18T00:00:00.000Z',
      },
    ]);
    const env = { METRICS: db, ANALYTICS_READ: 'tok', ANALYTICS_ACCOUNT: 'acct' };
    const trafficFetchImpl = async () => new Response(JSON.stringify({
      data: { viewer: { accounts: [{ byDay: [], byPath: [], bySource: [] }] } },
    }), { status: 200, headers: { 'content-type': 'application/json' } });

    const releasePayload = [makeRelease('0.7.11', '2026-12-23T12:00:00Z', 2000)];
    let githubCalls = 0;
    const githubFetchImpl = async () => {
      githubCalls++;
      return new Response(JSON.stringify(releasePayload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    const first = await report(env, 7, new Date('2026-12-24T01:00:00Z'), {
      trafficFetchImpl,
      githubFetchImpl,
      retryDelaysMs: [0],
    });
    assert.equal(githubCalls, 1);
    assert.equal(first.releases.length, 11);
    assert.equal(first.snapshotAt, '2026-12-24T01:00:00.000Z');

    // 当日已有快照时，后续请求不再触发按需补采
    const second = await report(env, 7, new Date('2026-12-24T01:02:00Z'), {
      trafficFetchImpl,
      githubFetchImpl,
      retryDelaysMs: [0],
    });
    assert.equal(githubCalls, 1);
    assert.equal(second.releases.length, 11);
  });

  it('degrades gracefully on 403 rate limit during on-demand backfill and respects 60s cooldown', async () => {
    resetOnDemandSyncState();
    const db = createMemoryMetricsDb([
      {
        day: '2026-12-13',
        asset_id: 900,
        version: '0.6.1',
        platform: 'macos',
        name: 'Solen_0.6.1_aarch64.dmg',
        downloads: 88,
        observed_at: '2026-12-13T16:17:00.000Z',
        created_at: '2026-12-10T00:00:00.000Z',
      },
    ]);
    const env = { METRICS: db, ANALYTICS_READ: 'tok', ANALYTICS_ACCOUNT: 'acct' };
    const trafficFetchImpl = async () => new Response(JSON.stringify({
      data: { viewer: { accounts: [{ byDay: [], byPath: [], bySource: [] }] } },
    }), { status: 200, headers: { 'content-type': 'application/json' } });

    let githubCalls = 0;
    const githubFetchImpl = async () => {
      githubCalls++;
      return new Response('API rate limit exceeded', {
        status: 403,
        headers: { 'x-ratelimit-remaining': '0' },
      });
    };

    const res1 = await report(env, 7, new Date('2026-12-24T01:00:00Z'), {
      trafficFetchImpl,
      githubFetchImpl,
      retryDelaysMs: [0],
    });
    assert.equal(githubCalls, 1);
    assert.equal(res1.releases.length, 1);
    assert.equal(res1.releases[0].downloads, 88);
    assert.ok(res1.issues.some(msg => msg.includes('HTTP 403') && msg.includes('x-ratelimit-remaining=0')));

    // 60 秒冷却期内不重复请求 GitHub
    await report(env, 7, new Date('2026-12-24T01:00:30Z'), {
      trafficFetchImpl,
      githubFetchImpl,
      retryDelaysMs: [0],
    });
    assert.equal(githubCalls, 1);

    // 超过 60 秒冷却期允许再次尝试
    await report(env, 7, new Date('2026-12-24T01:01:05Z'), {
      trafficFetchImpl,
      githubFetchImpl,
      retryDelaysMs: [0],
    });
    assert.equal(githubCalls, 2);
  });
});
