import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const EXPECTED_REPO = 'solen-app/plugins';
const RELEASE_DOWNLOAD_PREFIX = `https://github.com/${EXPECTED_REPO}/releases/download/`;
const MIRROR_DOWNLOAD_PREFIX = 'https://solenapp.org/mirror/plugins/';
const README_PREFIX = `https://raw.githubusercontent.com/${EXPECTED_REPO}/`;
const TARGET_TRIPLES = [
  'aarch64-apple-darwin',
  'x86_64-unknown-linux-gnu',
  'x86_64-pc-windows-msvc',
];
const MAX_DISPLAY_HOSTS = 24;
const MAX_SEARCH_HOSTS = 2800;
const MAX_HISTORY_ENTRIES = 10;

const PRIORITY_HOSTS = [
  'youtube.com',
  '*.youtube.com',
  'youtu.be',
  'bilibili.com',
  '*.bilibili.com',
  'b23.tv',
  'twitch.tv',
  '*.twitch.tv',
  'vimeo.com',
  'tiktok.com',
  '*.tiktok.com',
  'x.com',
  'twitter.com',
  'soundcloud.com',
  'nicovideo.jp',
  'bandcamp.com',
  '*.bandcamp.com',
  'dailymotion.com',
  'reddit.com',
  '*.reddit.com',
  'instagram.com',
  'facebook.com',
];

/**
 * 判断字符串是否包含控制字符（除换行外或全禁）。
 * @param {string} value
 * @param {boolean} [allowNewline]
 */
function hasControlChars(value, allowNewline = false) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (allowNewline && code === 0x0a) continue;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/**
 * 与桌面端 `apps/desktop/src/plugins/text.rs` `is_internal_host` 完全同构：
 * 过滤 RFC 2606 内部保留虚拟认领域名（`solen.invalid` / `*.solen.invalid`）。
 * @param {string} host
 */
export function isInternalHost(host) {
  const trimmed = String(host ?? '').trim().replace(/\.+$/, '');
  if (!trimmed) return true;
  const bare = trimmed.startsWith('*.') ? trimmed.slice(2) : trimmed;
  const lower = bare.toLowerCase();
  return lower === 'solen.invalid' || lower.endsWith('.solen.invalid');
}

/**
 * 归一化主机模式字符串（保持 `*.` 通配前缀与精确主机语义不变，转小写并去尾部点号）。
 * @param {string} rawHost
 */
function normalizeHostPattern(rawHost) {
  return rawHost.trim().replace(/\.+$/, '').toLowerCase();
}

/**
 * 归一化多语言映射对象。
 * @param {unknown} rawMap
 * @param {string} fallback
 * @param {string} label
 * @param {boolean} [allowNewline]
 */
function normalizeI18nMap(rawMap, fallback, label, allowNewline = false) {
  if (typeof fallback !== 'string' || !fallback.trim() || hasControlChars(fallback, allowNewline)) {
    throw new Error(`Invalid fallback text for ${label}`);
  }
  const base = fallback.trim();
  const obj = rawMap && typeof rawMap === 'object' && !Array.isArray(rawMap)
    ? /** @type {Record<string, unknown>} */ (rawMap)
    : {};
  /** @type {{ 'zh-Hans': string; 'zh-Hant': string; en: string }} */
  const out = {
    'zh-Hans': base,
    'zh-Hant': base,
    en: base,
  };
  for (const key of /** @type {const} */ (['zh-Hans', 'zh-Hant', 'en'])) {
    const val = obj[key];
    if (val !== undefined) {
      if (typeof val !== 'string' || !val.trim() || hasControlChars(val, allowNewline)) {
        throw new Error(`Invalid ${label}[${key}]`);
      }
      out[key] = val.trim();
    }
  }
  return out;
}

/**
 * 将 `provides.claims` 展开为同构认领规则（对齐桌面端 `crates/plugin/src/registry.rs`）。
 * @param {unknown} rawProvides
 */
function expandProvidesClaims(rawProvides) {
  if (!rawProvides || typeof rawProvides !== 'object' || Array.isArray(rawProvides)) {
    return [];
  }
  const p = /** @type {Record<string, unknown>} */ (rawProvides);
  if (!p.claims || typeof p.claims !== 'object' || Array.isArray(p.claims)) {
    return [];
  }
  const c = /** @type {Record<string, unknown>} */ (p.claims);
  /** @type {Record<string, unknown>} */
  const rule = {};
  if (Array.isArray(c.hosts)) {
    rule.hosts = c.hosts;
  }
  if (c.any_host === true) {
    rule.any_host = true;
  }
  if (c.refuse !== undefined && c.refuse !== null) {
    rule.refuse = c.refuse;
  }
  if (c.ask === true) {
    rule.ask = true;
  }
  return [rule];
}

/**
 * 从单版 `claims`（含 `provides.claims`）提取与桌面端一致的真实可见站点统计、展示样本与精确 `HostPattern` 列表。
 * @param {unknown} rawClaims
 * @param {unknown} [rawProvides]
 */
export function summarizeClaims(rawClaims, rawProvides) {
  if (rawClaims !== undefined && !Array.isArray(rawClaims)) {
    throw new Error('Expected claims to be an array');
  }
  const rules = [
    ...(Array.isArray(rawClaims) ? rawClaims : []),
    ...expandProvidesClaims(rawProvides),
  ];
  /** @type {string[]} */
  const allVisible = [];
  const seenPattern = new Set();
  let anyHost = false;

  for (const rawRule of rules) {
    if (!rawRule || typeof rawRule !== 'object' || Array.isArray(rawRule)) {
      throw new Error('Invalid claim rule entry');
    }
    const rule = /** @type {Record<string, unknown>} */ (rawRule);
    if (rule.refuse !== undefined && rule.refuse !== null) {
      continue;
    }
    if (rule.any_host === true) {
      anyHost = true;
    }
    const hosts = Array.isArray(rule.hosts) ? rule.hosts : [];
    for (const rawHost of hosts) {
      if (typeof rawHost !== 'string') continue;
      const clean = normalizeHostPattern(rawHost);
      if (!clean || isInternalHost(clean)) continue;
      if (!seenPattern.has(clean)) {
        seenPattern.add(clean);
        allVisible.push(clean);
      }
    }
  }

  /** @type {string[]} */
  const displayHosts = [];
  const pickedDisplay = new Set();
  for (const preferred of PRIORITY_HOSTS) {
    if (!preferred.startsWith('*.') && seenPattern.has(preferred) && !pickedDisplay.has(preferred)) {
      pickedDisplay.add(preferred);
      displayHosts.push(preferred);
    }
  }
  for (const host of allVisible) {
    if (displayHosts.length >= MAX_DISPLAY_HOSTS) break;
    if (!pickedDisplay.has(host)) {
      pickedDisplay.add(host);
      displayHosts.push(host);
    }
  }

  /** @type {string[]} */
  const searchHosts = [];
  const pickedSearch = new Set();
  for (const preferred of PRIORITY_HOSTS) {
    if (seenPattern.has(preferred) && !pickedSearch.has(preferred)) {
      pickedSearch.add(preferred);
      searchHosts.push(preferred);
    }
  }
  for (const pattern of allVisible) {
    if (searchHosts.length >= MAX_SEARCH_HOSTS) break;
    if (!pickedSearch.has(pattern)) {
      pickedSearch.add(pattern);
      searchHosts.push(pattern);
    }
  }

  return {
    hostCount: allVisible.length,
    anyHost,
    hosts: displayHosts,
    searchHosts,
  };
}

/**
 * 归一化协议第 3 版 `provides` 契约结构（剥离长正则表达式，仅保留契约能力与结构化元数据）。
 * @param {unknown} rawProvides
 */
function normalizeProvides(rawProvides) {
  if (rawProvides === undefined || rawProvides === null) {
    return null;
  }
  if (typeof rawProvides !== 'object' || Array.isArray(rawProvides)) {
    throw new Error('Expected provides to be an object');
  }
  const src = /** @type {Record<string, unknown>} */ (rawProvides);
  const keys = Object.keys(src);
  if (keys.length === 0) return null;

  /** @type {Record<string, unknown>} */
  const out = {};

  if (src.claims && typeof src.claims === 'object' && !Array.isArray(src.claims)) {
    const c = /** @type {Record<string, unknown>} */ (src.claims);
    const hasRefuse = c.refuse !== undefined && c.refuse !== null;
    const uniqueVisibleHosts = new Set();
    if (!hasRefuse && Array.isArray(c.hosts)) {
      for (const h of c.hosts) {
        if (typeof h === 'string') {
          const clean = normalizeHostPattern(h);
          if (clean && !isInternalHost(clean)) {
            uniqueVisibleHosts.add(clean);
          }
        }
      }
    }
    out.claims = {
      version: typeof c.version === 'number' ? c.version : 1,
      anyHost: !hasRefuse && c.any_host === true,
      ask: c.ask === true,
      hostCount: uniqueVisibleHosts.size,
    };
  }

  if (src.storage && typeof src.storage === 'object' && !Array.isArray(src.storage)) {
    const s = /** @type {Record<string, unknown>} */ (src.storage);
    out.storage = {
      version: typeof s.version === 'number' ? s.version : 1,
      accounts: s.accounts === true,
    };
  }

  if (src.generic && typeof src.generic === 'object' && !Array.isArray(src.generic)) {
    const g = /** @type {Record<string, unknown>} */ (src.generic);
    const rawLists = Array.isArray(g.lists) ? g.lists : [];
    const lists = rawLists
      .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
      .map((item) => {
        const entry = /** @type {Record<string, unknown>} */ (item);
        const id = String(entry.id ?? '').trim();
        const title = String(entry.title ?? '').trim();
        if (!id || !title) {
          throw new Error('Invalid provides.generic.lists item');
        }
        return {
          id,
          title,
          titleI18n: normalizeI18nMap(entry.title_i18n, title, `generic.lists[${id}].title`),
          requiresAccount: entry.requires_account === true,
        };
      });
    out.generic = {
      version: typeof g.version === 'number' ? g.version : 1,
      hasSearch: Boolean(g.search && typeof g.search === 'object'),
      lists,
    };
  }

  if (src.video && typeof src.video === 'object' && !Array.isArray(src.video)) {
    const v = /** @type {Record<string, unknown>} */ (src.video);
    out.video = {
      version: typeof v.version === 'number' ? v.version : 1,
      search: v.search === true,
      browse: v.browse === true,
    };
  }

  if (src.torrent && typeof src.torrent === 'object' && !Array.isArray(src.torrent)) {
    const t = /** @type {Record<string, unknown>} */ (src.torrent);
    out.torrent = {
      version: typeof t.version === 'number' ? t.version : 1,
      files: t.files === true,
    };
  }

  return Object.keys(out).length > 0 ? out : null;
}

/**
 * 校验并归一化单条渠道版本记录。
 * @param {unknown} rawRel
 * @param {string} pluginId
 * @param {string} channel
 */
function normalizeRelease(rawRel, pluginId, channel) {
  if (!rawRel || typeof rawRel !== 'object' || Array.isArray(rawRel)) {
    throw new Error(`Invalid release object for ${pluginId} (${channel})`);
  }
  const rel = /** @type {Record<string, unknown>} */ (rawRel);
  const version = typeof rel.version === 'string' ? rel.version.trim() : '';
  if (!version || !/^[A-Za-z0-9.+-_]{1,64}$/.test(version)) {
    throw new Error(`Invalid release version for ${pluginId} (${channel}): ${String(rel.version)}`);
  }
  const packageVersion =
    typeof rel.package_version === 'string' && rel.package_version.trim()
      ? rel.package_version.trim()
      : null;
  const commit = typeof rel.commit === 'string' ? rel.commit.trim() : '';
  if (!/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error(`Invalid 40-char commit hash for ${pluginId}@${version}`);
  }
  const url = typeof rel.url === 'string' ? rel.url.trim() : '';
  if (!url.startsWith(RELEASE_DOWNLOAD_PREFIX) || !url.endsWith('.zip')) {
    throw new Error(`Unexpected package URL for ${pluginId}@${version}: ${url}`);
  }
  const mirrorUrl = MIRROR_DOWNLOAD_PREFIX + url.slice(RELEASE_DOWNLOAD_PREFIX.length);

  if (!Number.isSafeInteger(rel.size) || /** @type {number} */ (rel.size) <= 0) {
    throw new Error(`Invalid package byte size for ${pluginId}@${version}`);
  }
  const sha256 = typeof rel.sha256 === 'string' ? rel.sha256.trim() : '';
  if (!/^[0-9a-f]{64}$/.test(sha256)) {
    throw new Error(`Invalid SHA-256 digest for ${pluginId}@${version}`);
  }
  if (!Number.isSafeInteger(rel.updated_at) || /** @type {number} */ (rel.updated_at) <= 0) {
    throw new Error(`Invalid updated_at timestamp for ${pluginId}@${version}`);
  }
  if (!Number.isSafeInteger(rel.protocol) || /** @type {number} */ (rel.protocol) < 1 || /** @type {number} */ (rel.protocol) > 3) {
    throw new Error(`Unsupported protocol version for ${pluginId}@${version}: ${String(rel.protocol)}`);
  }
  let minSolenVersion = null;
  if (rel.min_solen_version !== null && rel.min_solen_version !== undefined) {
    if (typeof rel.min_solen_version !== 'string' || !/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(rel.min_solen_version)) {
      throw new Error(`Invalid min_solen_version for ${pluginId}@${version}: ${String(rel.min_solen_version)}`);
    }
    minSolenVersion = rel.min_solen_version;
  }
  let uiVersion = null;
  if (rel.ui_version !== null && rel.ui_version !== undefined) {
    if (!Number.isSafeInteger(rel.ui_version) || (rel.ui_version !== 1 && rel.ui_version !== 2)) {
      throw new Error(`Invalid ui_version for ${pluginId}@${version}: ${String(rel.ui_version)}`);
    }
    uiVersion = /** @type {1 | 2} */ (rel.ui_version);
  }

  if (!Array.isArray(rel.ops) || rel.ops.length === 0 || !rel.ops.every((x) => typeof x === 'string' && x.length > 0)) {
    throw new Error(`Invalid ops array for ${pluginId}@${version}`);
  }
  if (!Array.isArray(rel.runtimes) || rel.runtimes.length === 0 || !rel.runtimes.every((x) => typeof x === 'string' && x.length > 0)) {
    throw new Error(`Invalid runtimes array for ${pluginId}@${version}`);
  }
  const rawPerms = Array.isArray(rel.permissions) ? rel.permissions : [];
  if (!rawPerms.every((x) => x === 'browser-cookies' || x === 'any-host')) {
    throw new Error(`Unexpected permission value for ${pluginId}@${version}`);
  }

  const rawWheels = rel.wheels && typeof rel.wheels === 'object' && !Array.isArray(rel.wheels)
    ? /** @type {Record<string, unknown>} */ (rel.wheels)
    : {};
  /** @type {Record<string, { count: number; size: number }>} */
  const wheels = {};
  for (const triple of TARGET_TRIPLES) {
    const item = rawWheels[triple] && typeof rawWheels[triple] === 'object' && !Array.isArray(rawWheels[triple])
      ? /** @type {Record<string, unknown>} */ (rawWheels[triple])
      : { count: 0, size: 0 };
    const count = Number.isSafeInteger(item.count) && /** @type {number} */ (item.count) >= 0 ? /** @type {number} */ (item.count) : 0;
    const size = Number.isSafeInteger(item.size) && /** @type {number} */ (item.size) >= 0 ? /** @type {number} */ (item.size) : 0;
    wheels[triple] = { count, size };
  }

  const claimsSummary = summarizeClaims(rel.claims, rel.provides);
  const provides = normalizeProvides(rel.provides);

  return {
    release: {
      version,
      packageVersion,
      prerelease: rel.prerelease === true,
      commit,
      url,
      mirrorUrl,
      size: /** @type {number} */ (rel.size),
      sha256,
      wheels,
      updatedAt: /** @type {number} */ (rel.updated_at),
      protocol: /** @type {1 | 2 | 3} */ (rel.protocol),
      minSolenVersion,
      uiVersion,
      ops: /** @type {string[]} */ (rel.ops),
      runtimes: /** @type {string[]} */ (rel.runtimes),
      permissions: /** @type {Array<'browser-cookies' | 'any-host'>} */ (rawPerms),
      follow: typeof rel.follow === 'string' && rel.follow.trim() ? rel.follow.trim() : null,
      hasSettings: rel.has_settings === true,
      provides,
      hostCount: claimsSummary.hostCount,
      anyHost: claimsSummary.anyHost,
      hosts: claimsSummary.hosts,
    },
    searchHosts: claimsSummary.searchHosts,
  };
}

/**
 * 校验并提炼官方 `index-v2.json` 为官网确定性快照对象。
 * @param {unknown} rawIndex
 */
export function normalizePluginsIndex(rawIndex) {
  if (!rawIndex || typeof rawIndex !== 'object' || Array.isArray(rawIndex)) {
    throw new Error('Expected index-v2.json top-level object');
  }
  const doc = /** @type {Record<string, unknown>} */ (rawIndex);
  if (doc.version !== 2) {
    throw new Error(`Expected index-v2.json version 2, got ${String(doc.version)}`);
  }
  if (doc.repository !== EXPECTED_REPO) {
    throw new Error(`Expected repository ${EXPECTED_REPO}, got ${String(doc.repository)}`);
  }
  if (!Number.isSafeInteger(doc.generated_at) || /** @type {number} */ (doc.generated_at) <= 0) {
    throw new Error('Invalid generated_at timestamp in index-v2.json');
  }
  if (!Array.isArray(doc.plugins) || doc.plugins.length === 0) {
    throw new Error('Expected non-empty plugins list in index-v2.json');
  }

  const seenIds = new Set();
  const plugins = doc.plugins.map((rawPlugin) => {
    if (!rawPlugin || typeof rawPlugin !== 'object' || Array.isArray(rawPlugin)) {
      throw new Error('Invalid plugin entry in index-v2.json');
    }
    const p = /** @type {Record<string, unknown>} */ (rawPlugin);
    const id = typeof p.id === 'string' ? p.id.trim() : '';
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)) {
      throw new Error(`Invalid plugin id: ${String(p.id)}`);
    }
    if (seenIds.has(id)) {
      throw new Error(`Duplicate plugin id in index-v2.json: ${id}`);
    }
    seenIds.add(id);

    const name = typeof p.name === 'string' ? p.name.trim() : '';
    const author = typeof p.author === 'string' && p.author.trim() ? p.author.trim() : 'solen';
    const description = typeof p.description === 'string' ? p.description.trim() : '';
    const defaultChannel = typeof p.default_channel === 'string' ? p.default_channel.trim() : '';
    const readmeUrl = typeof p.readme_url === 'string' ? p.readme_url.trim() : '';
    if (!name || !description || !defaultChannel) {
      throw new Error(`Missing required metadata fields on plugin ${id}`);
    }
    if (!readmeUrl.startsWith(README_PREFIX)) {
      throw new Error(`Unexpected readme_url on plugin ${id}: ${readmeUrl}`);
    }

    const rawChannels = p.channels && typeof p.channels === 'object' && !Array.isArray(p.channels)
      ? /** @type {Record<string, unknown>} */ (p.channels)
      : null;
    if (!rawChannels || !Array.isArray(rawChannels[defaultChannel]) || rawChannels[defaultChannel].length === 0) {
      throw new Error(`Missing default channel ${defaultChannel} releases on plugin ${id}`);
    }

    /** @type {Record<string, ReturnType<typeof normalizeRelease>['release'][]>} */
    const channels = {};
    /** @type {string[]} */
    let primarySearchHosts = [];

    for (const chName of Object.keys(rawChannels).sort()) {
      const rawList = rawChannels[chName];
      if (!Array.isArray(rawList) || rawList.length === 0) {
        throw new Error(`Empty channel ${chName} on plugin ${id}`);
      }
      channels[chName] = rawList.map((entry, idx) => {
        const parsed = normalizeRelease(entry, id, chName);
        if (chName === defaultChannel && idx === 0) {
          primarySearchHosts = parsed.searchHosts;
        }
        return parsed.release;
      });
    }

    const primaryLatest = channels[defaultChannel][0];
    const nameI18n = normalizeI18nMap(p.name_i18n, name, `${id}.name`);
    const descriptionI18n = normalizeI18nMap(p.description_i18n, description, `${id}.description`);

    const rawHistory = Array.isArray(p.history) ? p.history : [];
    const history = rawHistory.slice(0, MAX_HISTORY_ENTRIES).map((hItem) => {
      if (!hItem || typeof hItem !== 'object' || Array.isArray(hItem)) {
        throw new Error(`Invalid history entry on plugin ${id}`);
      }
      const h = /** @type {Record<string, unknown>} */ (hItem);
      const ver = typeof h.version === 'string' ? h.version.trim() : '';
      const ch = typeof h.channel === 'string' ? h.channel.trim() : defaultChannel;
      const summary = typeof h.summary === 'string' ? h.summary.trim() : '';
      const publishedAt = Number.isSafeInteger(h.published_at) ? /** @type {number} */ (h.published_at) : primaryLatest.updatedAt;
      if (!ver || !summary) {
        throw new Error(`Incomplete history record on plugin ${id}`);
      }
      return {
        version: ver,
        channel: ch,
        publishedAt,
        summaryI18n: normalizeI18nMap(h.summary_i18n, summary, `${id}.history[${ver}].summary`),
      };
    });

    return {
      id,
      author,
      defaultChannel,
      readmeUrl,
      sourceUrl: `https://github.com/${EXPECTED_REPO}/tree/main/plugins/${id}`,
      nameI18n,
      descriptionI18n,
      channels,
      searchHosts: primarySearchHosts,
      history,
    };
  });

  plugins.sort((a, b) => a.id.localeCompare(b.id));

  return {
    version: 2,
    repository: EXPECTED_REPO,
    indexUrl: `${RELEASE_DOWNLOAD_PREFIX}index/index-v2.json`,
    mirrorIndexUrl: `${MIRROR_DOWNLOAD_PREFIX}index-v2.json`,
    generatedAt: /** @type {number} */ (doc.generated_at),
    plugins,
  };
}

const isCliEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCliEntry) {
  const rawInput = JSON.parse(readFileSync(0, 'utf8'));
  const snapshot = normalizePluginsIndex(rawInput);
  writeFileSync(
    new URL('../src/data/plugins-index.json', import.meta.url),
    JSON.stringify(snapshot, null, 2) + '\n',
  );
}
