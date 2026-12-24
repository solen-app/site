const releasesURL = 'https://api.github.com/repos/solen-app/solen/releases';
const taipeiDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' });
const DEFAULT_TIMEOUT_MS = 12000;
const DEFAULT_RETRY_DELAYS_MS = [500, 1500];

function parseVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function isAtLeastVersion(version, target) {
  const current = parseVersion(version);
  const expected = parseVersion(target);
  if (!current || !expected) return false;
  for (let i = 0; i < 3; i++) {
    if (current[i] !== expected[i]) return current[i] > expected[i];
  }
  return true;
}

export function installerNames(version) {
  const legacy = /^0\.[1-5]\./.test(version);
  const prefix = legacy ? 'hs-dlx' : 'solen';
  const names = {
    macos: `${legacy ? 'hs-dlx' : 'Solen'}_${version}_aarch64.dmg`,
    windows: `${prefix}_${version}_x64-setup.exe`,
    linux: `${prefix}_${version}_amd64.deb`,
  };
  if (!legacy && version !== '0.6.0') {
    names['windows-portable'] = `solen_${version}_x64.zip`;
  }
  if (isAtLeastVersion(version, '0.7.10')) {
    names['windows-arm64'] = `solen_${version}_arm64-setup.exe`;
    names['windows-arm64-portable'] = `solen_${version}_arm64.zip`;
    names['linux-arm64'] = `solen_${version}_arm64.deb`;
    names['linux-rpm'] = `solen_${version}_x86_64.rpm`;
    names['linux-arm64-rpm'] = `solen_${version}_aarch64.rpm`;
    names['linux-flatpak'] = `solen_${version}_x86_64.flatpak`;
    names['linux-arm64-flatpak'] = `solen_${version}_aarch64.flatpak`;
  }
  return names;
}

function sleep(ms) {
  return ms > 0 ? new Promise(resolve => setTimeout(resolve, ms)) : Promise.resolve();
}

async function fetchReleasesPage(page, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const retryDelaysMs = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const token = typeof options.token === 'string' ? options.token.trim() : '';
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'solen-site-metrics',
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const url = `${releasesURL}?per_page=100&page=${page}`;
  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await fetchImpl(url, {
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (attempt < retryDelaysMs.length) {
        await sleep(retryDelaysMs[attempt]);
        continue;
      }
      throw new Error(`GitHub releases page ${page}: ${error.message || 'network error'}`);
    }

    if (response.ok) return response;

    const remaining = response.headers.get('x-ratelimit-remaining');
    if (response.status >= 500 && attempt < retryDelaysMs.length) {
      await sleep(retryDelaysMs[attempt]);
      continue;
    }

    const rateNote = remaining != null ? `, x-ratelimit-remaining=${remaining}` : '';
    const error = new Error(`GitHub releases page ${page}: HTTP ${response.status}${rateNote}`);
    error.status = response.status;
    error.rateLimitRemaining = remaining;
    throw error;
  }
}

async function* stableReleases(options = {}) {
  for (let page = 1; ; page++) {
    const response = await fetchReleasesPage(page, options);
    const releases = await response.json();
    if (!Array.isArray(releases) || !releases.length) throw new Error(`Invalid GitHub releases page ${page}`);
    for (const release of releases) {
      if (release.draft === true || release.prerelease === true) continue;
      if (release.draft !== false || release.prerelease !== false || !/^v\d+\.\d+\.\d+$/.test(release.tag_name) ||
          !Number.isFinite(Date.parse(release.published_at)) || !Array.isArray(release.assets)) {
        throw new Error(`Invalid stable GitHub release: ${release.tag_name}`);
      }
      yield release;
    }
    if (!response.headers.get('link')?.includes('rel="next"')) break;
  }
}

export async function syncReleases(db, now = new Date(), options = {}) {
  const token = options.token ?? options.GITHUB_TOKEN;
  const minIntervalMs = options.minIntervalMs ?? 0;
  const day = taipeiDay.format(now);
  if (minIntervalMs > 0) {
    const latest = await db.prepare('SELECT max(observed_at) AS observed_at FROM github_snapshots WHERE day = ?1')
      .bind(day)
      .first('observed_at');
    const latestMs = latest ? Date.parse(latest) : NaN;
    if (Number.isFinite(latestMs) && now.getTime() >= latestMs && now.getTime() - latestMs < minIntervalMs) {
      return 0;
    }
  }
  const observedAt = now.toISOString();
  // 同日重跑替换整个快照，包括被撤回的资产。并发时仅保留较晚的采样。
  const remove = db.prepare('DELETE FROM github_snapshots WHERE day = ? AND observed_at <= ?');
  const insert = db.prepare(`
    INSERT INTO github_snapshots (day, asset_id, version, platform, name, downloads, observed_at, created_at)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
    WHERE NOT EXISTS (SELECT 1 FROM github_snapshots WHERE day = ?1 AND observed_at > ?7)
  `);
  const writes = [];
  for await (const release of stableReleases({ ...options, token })) {
    const version = release.tag_name.slice(1);
    const assets = new Map(release.assets.map(asset => [asset.name, asset]));
    for (const [platform, name] of Object.entries(installerNames(version))) {
      const asset = assets.get(name);
      if (asset?.state !== 'uploaded' || !Number.isSafeInteger(asset.id) || asset.id <= 0 ||
          !Number.isSafeInteger(asset.download_count) || asset.download_count < 0 ||
          !Number.isFinite(Date.parse(asset.created_at))) {
        throw new Error(`Incomplete GitHub release asset: ${name}`);
      }
      writes.push(insert.bind(day, asset.id, version, platform, name, asset.download_count,
        observedAt, new Date(asset.created_at).toISOString()));
    }
  }
  if (!writes.length) throw new Error('No stable GitHub release assets');
  const [, ...results] = await db.batch([remove.bind(day, observedAt), ...writes]);
  return results.reduce((count, result) => count + result.meta.changes, 0);
}

export async function releaseReport(db, start, today, issues) {
  // 区间内没有采样时，累计值仍对应最后一次成功采样的时间。
  const { results } = await db.prepare(`
    SELECT day, observed_at, version, platform, asset_id, downloads, created_at
    FROM github_snapshots
    WHERE day BETWEEN min(?1, (SELECT max(day) FROM github_snapshots WHERE day <= ?2)) AND ?2
    ORDER BY day
  `).bind(start, today).all();
  const snapshotStartAt = results[0]?.day === start ? results[0].observed_at : null;
  const last = results.at(-1);
  if (!last) {
    issues.push('暂无 GitHub 安装包快照。');
    return { releases: [], snapshotStartAt, snapshotAt: null };
  }

  const complete = snapshotStartAt && last.day === today && start !== today;
  if (last.day !== today) {
    issues.push(`今天还没有 GitHub 快照，累计下载截至 ${last.day}，暂不显示增量。`);
  } else if (!snapshotStartAt) {
    issues.push(`缺少 ${start} 的 GitHub 快照，暂不显示增量。`);
  }

  const counters = new Map();
  let day;
  let previousDay;
  let gap = false;
  for (const row of results) {
    if (day !== row.day) {
      previousDay = day;
      day = row.day;
      if (previousDay && Date.parse(day) - Date.parse(previousDay) > 86400000) gap = true;
    }
    const key = row.version + '/' + row.platform;
    const prior = counters.get(key);
    let base = null;
    if (row.day === start) {
      base = row.downloads;
    } else if (prior) {
      // 更换资产、撤回后重现或计数回退时，后续恢复增长也不能沿用原基准。
      if (prior.asset_id === row.asset_id && prior.day === previousDay && row.downloads >= prior.downloads) {
        base = prior.base;
      }
    } else if (snapshotStartAt && row.created_at > snapshotStartAt && row.created_at <= row.observed_at) {
      base = 0;
    }
    counters.set(key, { ...row, base });
  }

  const releases = [];
  for (const row of counters.values()) {
    if (row.day !== last.day) continue;
    const { version, platform, downloads, base } = row;
    releases.push({ version, platform, downloads, delta: complete && base != null ? downloads - base : null });
  }
  if (releases.length < counters.size) {
    issues.push('部分安装包已从 GitHub 撤回，累计只包含末次采样仍公开的安装包。');
  }
  if (complete && gap) issues.push('中间有日期缺少 GitHub 快照，增量按两端的累计值计算。');
  if (complete && releases.some(row => row.delta == null)) {
    issues.push('部分安装包被替换、累计值回退或缺少可比记录，相应增量显示为「—」。');
  }
  return { releases, snapshotStartAt, snapshotAt: last.observed_at };
}
