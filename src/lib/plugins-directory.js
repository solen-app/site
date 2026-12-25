import { buildSolenPluginDeepLink, DEFAULT_PLUGINS_REPO } from './deeplink.js';

/**
 * 官方插件推荐展示顺序（新增插件自动按 ID 字典序排在后面，无硬编码特例分支）。
 */
const PREFERRED_DISPLAY_ORDER = [
  'yt-dlp',
  'telegram',
  'github',
  'huggingface',
  'webdav',
  'gallery',
];

/**
 * 官方插件包内 `plugin.json` 声明的短标（`badge`）与静态图标映射；未在此表中的新插件自动按通用规则生成短标。
 * @type {Record<string, { badge: string; iconPath: string | null; detailRoute: string | null }>}
 */
const PLUGIN_VISUAL_META = {
  'yt-dlp': { badge: 'YT', iconPath: null, detailRoute: '/yt-dlp' },
  telegram: { badge: 'TG', iconPath: '/plugins/telegram.png', detailRoute: null },
  github: { badge: 'GH', iconPath: '/plugins/github.png', detailRoute: null },
  huggingface: { badge: 'HF', iconPath: '/plugins/huggingface.png', detailRoute: null },
  webdav: { badge: 'WD', iconPath: '/plugins/webdav.png', detailRoute: null },
  gallery: { badge: 'GA', iconPath: null, detailRoute: null },
};

/**
 * 辅助场景检索词与三语能力亮点（补充 `index-v2.json` 之外的自然语言搜索别名，如 B站、大模型、群晖、播客等）。
 * @type {Record<string, { aliases: string[]; highlights: { en: string[]; zh: string[]; 'zh-hant': string[] } }>}
 */
const PLUGIN_ENRICHMENT = {
  'yt-dlp': {
    aliases: ['video', 'audio', 'livestream', 'subtitle', 'm3u8', 'dash', 'youtube', 'bilibili', 'b站', '油管', '视频', '直播', '字幕'],
    highlights: {
      en: ['2,700+ video & audio domains', 'Follows upstream (stable / nightly)', 'One-click previous version rollback'],
      zh: ['覆盖 2,700+ 音视频站点规则', '自动跟进上游（stable / nightly）', '站点改版可一键换回上一版'],
      'zh-hant': ['涵蓋 2,700+ 影音網站規則', '自動跟進上游（stable / nightly）', '網站改版可一鍵切換回上一版'],
    },
  },
  telegram: {
    aliases: ['tdlib', 'tdjson', 'chat', 'channel', 'forum', 'topic', 't.me', '频道', '群组', '话题', '电报'],
    highlights: {
      en: ['Native Places folder & topic tree', 'Account-isolated multiplex session', 'Direct message link & resume support'],
      zh: ['原生「位置」文件夹与群组话题树', '按账号物理分槽多路复用会话', '支持消息直链与跨重启断点续传'],
      'zh-hant': ['原生「位置」資料夾與群組話題樹', '依帳號實體分槽多工複用工作階段', '支援訊息連結與跨重啟斷點續傳'],
    },
  },
  github: {
    aliases: ['release', 'archive', 'lfs', 'tag', 'branch', 'sha256', 'pat', '开源', '发行版', '安装包', '仓库'],
    highlights: {
      en: ['⌘K repo search & My Starred lists', 'OS & CPU architecture asset filter', 'Auto Release digest & Git LFS SHA-256'],
      zh: ['接入 ⌘K 搜索与已登录星标/仓库列表', '按操作系统与芯片架构筛选安装包', '自动带入 Release 与 Git LFS SHA-256'],
      'zh-hant': ['接入 ⌘K 搜尋與已登入星標／儲存庫清單', '依作業系統與晶片架構篩選安裝檔', '自動帶入 Release 與 Git LFS SHA-256'],
    },
  },
  huggingface: {
    aliases: ['llm', 'gguf', 'safetensors', 'model', 'dataset', 'hf-mirror', 'qwen', 'llama', '大模型', '权重', '量化', '数据集'],
    highlights: {
      en: ['⌘K model/dataset search & GGUF filter', 'Pinned 40-char commit SHA & LFS digest', 'Supports hf-mirror.com & gated tokens'],
      zh: ['接入 ⌘K 搜索与 GGUF 量化精度筛选', '锁定 40 位提交修订号与 LFS 校验', '支持 hf-mirror.com 镜像与受限模型令牌'],
      'zh-hant': ['接入 ⌘K 搜尋與 GGUF 量化精度篩選', '鎖定 40 字元提交修訂號與 LFS 校驗', '支援 hf-mirror.com 鏡像與受限模型權杖'],
    },
  },
  webdav: {
    aliases: ['openlist', 'alist', 'nextcloud', 'synology', 'nas', 'owncloud', '网盘', '自建', '群晖', '挂载'],
    highlights: {
      en: ['Native Places multi-account directory', 'Strictly read-only (no remote delete)', 'Auto link refresh on expiring URLs'],
      zh: ['接入原生「位置」多账号目录工作台', '严格只读连接器（零远端写入/删除）', '短期签名直链过期自动刷新续传'],
      'zh-hant': ['接入原生「位置」多帳號目錄工作台', '嚴格唯讀連接器（零遠端寫入／刪除）', '短期簽章連結過期自動更新續傳'],
    },
  },
  gallery: {
    aliases: ['wikimedia', 'commons', 'podcast', 'rss', 'atom', 'jsonfeed', 'album', '画廊', '图集', '播客', '订阅'],
    highlights: {
      en: ['Wikimedia galleries & Podcast RSS/JSON', 'Protocol v3 claims batch expansion', 'Retry failed items without re-downloading'],
      zh: ['解析 Wikimedia 图集与播客 RSS/JSON', '协议 v3 纯解析层批量展开建单', '部分失败仅补下失败条目零重下'],
      'zh-hant': ['解析 Wikimedia 圖集與播客 RSS/JSON', '協定 v3 純解析層批次展開建單', '部分失敗時僅補下載失敗項目'],
    },
  },
};

const V1_KNOWN_OPS = ['resolve', 'download', 'claim', 'options', 'key', 'segment', 'search'];
const V2_KNOWN_OPS = [...V1_KNOWN_OPS, 'login', 'browse', 'logout', 'cleanup'];
const V3_0712_KNOWN_OPS = [
  ...V2_KNOWN_OPS,
  'claims.resolve_url',
  'storage.roots',
  'storage.list',
  'storage.resolve',
  'generic.search',
  'generic.list',
];
const KNOWN_PERMISSIONS = ['any-host', 'browser-cookies'];

/**
 * 宿主兼容筛选档位定义（与桌面端 `crates/plugin/src/registry.rs` 及 `registry_minisign.py` 选包矩阵完全对齐）。
 */
export const HOST_COMPAT_PROFILES = {
  all: {
    key: 'all',
    solenVersion: null,
    maxProtocol: 3,
    supportedUiVersions: [1, 2],
    supportedRuntimes: ['python', 'quickjs'],
    knownOps: V3_0712_KNOWN_OPS,
    knownPermissions: KNOWN_PERMISSIONS,
    supportedContracts: { claims: [1], storage: [1], generic: [1] },
  },
  '0.7.12': {
    key: '0.7.12',
    solenVersion: '0.7.12',
    maxProtocol: 3,
    supportedUiVersions: [1, 2],
    supportedRuntimes: ['python', 'quickjs'],
    knownOps: V3_0712_KNOWN_OPS,
    knownPermissions: KNOWN_PERMISSIONS,
    supportedContracts: { claims: [1], storage: [1], generic: [1] },
  },
  '0.7.2': {
    key: '0.7.2',
    solenVersion: '0.7.2',
    maxProtocol: 2,
    supportedUiVersions: [1, 2],
    supportedRuntimes: ['python', 'quickjs'],
    knownOps: V2_KNOWN_OPS,
    knownPermissions: KNOWN_PERMISSIONS,
    supportedContracts: {},
  },
  '0.7.1': {
    key: '0.7.1',
    solenVersion: '0.7.1',
    maxProtocol: 2,
    supportedUiVersions: [1],
    supportedRuntimes: ['python', 'quickjs'],
    knownOps: V2_KNOWN_OPS,
    knownPermissions: KNOWN_PERMISSIONS,
    supportedContracts: {},
  },
  '0.6.1': {
    key: '0.6.1',
    solenVersion: '0.6.1',
    maxProtocol: 1,
    supportedUiVersions: [],
    supportedRuntimes: ['python', 'quickjs'],
    knownOps: V1_KNOWN_OPS,
    knownPermissions: KNOWN_PERMISSIONS,
    supportedContracts: {},
  },
};

/**
 * 解析三段非负十进制宿主版本号（拒绝前导零与附加后缀）。
 * @param {string | null | undefined} raw
 * @returns {[number, number, number] | null}
 */
export function parseSolenVersion(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  const parts = raw.split('.');
  if (parts.length !== 3) return null;
  /** @type {number[]} */
  const nums = [];
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d*)$/.test(part)) return null;
    nums.push(Number(part));
  }
  return [nums[0], nums[1], nums[2]];
}

/**
 * 比较两个三段版本号元组。
 * @param {[number, number, number]} a
 * @param {[number, number, number]} b
 */
export function compareVersionTuple(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

/**
 * 从任意插件 ID 生成 1–4 位大写 ASCII 短标（回退逻辑）。
 * @param {string} pluginId
 */
export function derivePluginBadge(pluginId) {
  const preset = PLUGIN_VISUAL_META[pluginId]?.badge;
  if (preset) return preset;
  const parts = String(pluginId ?? '')
    .split(/[-_]+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return parts
      .slice(0, 3)
      .map((seg) => seg[0].toUpperCase())
      .join('');
  }
  return String(pluginId ?? 'PL')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 2)
    .toUpperCase() || 'PL';
}

/**
 * 提取单版记录的契约能力角色（优先读取协议第 3 版 `provides`，向下兼容协议第 1/2 版 `ops`）。
 * @param {{ provides?: Record<string, any> | null; ops: string[] }} release
 * @returns {Array<'storage' | 'generic' | 'claims'>}
 */
export function extractContractRoles(release) {
  /** @type {Array<'storage' | 'generic' | 'claims'>} */
  const roles = [];
  const p = release.provides ?? null;
  const ops = Array.isArray(release.ops) ? release.ops : [];

  if (p) {
    if (p.storage) roles.push('storage');
    if (p.generic || p.video || p.torrent) roles.push('generic');
    if (p.claims) roles.push('claims');
  } else {
    if (ops.includes('storage.roots') || ops.includes('storage.list') || ops.includes('storage.resolve')) {
      roles.push('storage');
    }
    if (ops.includes('browse') || ops.includes('search') || ops.includes('generic.list') || ops.includes('generic.search')) {
      roles.push('generic');
    }
    if (ops.includes('resolve') || ops.includes('claims.resolve_url') || ops.includes('download') || ops.includes('key') || ops.includes('segment')) {
      roles.push('claims');
    }
  }
  return roles;
}

/**
 * 判断版本记录是否命中功能区 / 契约筛选条件（与桌面端 `apps/desktop/src/plugins/text.rs` `Category::matches` 完全一致）。
 * @param {{ provides?: Record<string, any> | null; ops: string[] }} release
 * @param {'all' | 'storage' | 'generic' | 'claims'} capability
 */
export function matchesCapabilityFilter(release, capability) {
  if (!capability || capability === 'all') return true;
  const roles = extractContractRoles(release);
  return roles.includes(capability);
}

/**
 * 判断单个插件版本是否兼容指定宿主版本档位（对齐桌面端 `Release::check_compat` 与 `registry_minisign.py`）。
 * @param {{
 *   protocol: number;
 *   minSolenVersion: string | null;
 *   uiVersion: number | null;
 *   ops?: string[];
 *   permissions?: string[];
 *   runtimes: string[];
 *   provides?: Record<string, any> | null;
 * }} release
 * @param {'all' | '0.7.12' | '0.7.2' | '0.7.1' | '0.6.1'} hostKey
 */
export function isReleaseCompatibleWithHost(release, hostKey) {
  if (!hostKey || hostKey === 'all') return true;
  const profile = HOST_COMPAT_PROFILES[hostKey];
  if (!profile || !profile.solenVersion) return true;

  if (release.protocol < 1 || release.protocol > profile.maxProtocol) {
    return false;
  }
  if (hostKey === '0.6.1') {
    if (release.minSolenVersion !== null || release.uiVersion !== null || Boolean(release.provides)) {
      return false;
    }
  } else if (release.minSolenVersion !== null) {
    const reqTuple = parseSolenVersion(release.minSolenVersion);
    const hostTuple = parseSolenVersion(profile.solenVersion);
    if (!reqTuple || !hostTuple || compareVersionTuple(reqTuple, hostTuple) > 0) {
      return false;
    }
  }

  if (release.uiVersion !== null && !profile.supportedUiVersions.includes(release.uiVersion)) {
    return false;
  }

  const runtimes = Array.isArray(release.runtimes) ? release.runtimes : ['python'];
  if (!runtimes.every((rt) => profile.supportedRuntimes.includes(rt))) {
    return false;
  }

  const ops = Array.isArray(release.ops) ? release.ops : [];
  if (!ops.every((op) => profile.knownOps.includes(op))) {
    return false;
  }

  const perms = Array.isArray(release.permissions) ? release.permissions : [];
  if (!perms.every((perm) => profile.knownPermissions.includes(perm))) {
    return false;
  }

  if (release.provides && typeof release.provides === 'object') {
    const supportedContracts = /** @type {Record<string, number[]>} */ (profile.supportedContracts || {});
    for (const [contractName, spec] of Object.entries(release.provides)) {
      const allowedVersions = supportedContracts[contractName];
      if (!Array.isArray(allowedVersions)) {
        return false;
      }
      const ver = spec && typeof spec === 'object' && typeof spec.version === 'number' ? spec.version : 1;
      if (!allowedVersions.includes(ver)) {
        return false;
      }
    }
  }

  return true;
}

/**
 * 从插件指定渠道按从新到旧挑选最新兼容版本（对齐 `select_compatible_release`）。
 * @param {{ defaultChannel: string; channels: Record<string, any[]> }} plugin
 * @param {'all' | '0.7.12' | '0.7.2' | '0.7.1' | '0.6.1'} [hostKey]
 * @param {string} [channel]
 */
export function selectCompatibleRelease(plugin, hostKey = 'all', channel) {
  const ch = channel || plugin.defaultChannel;
  const list = plugin.channels?.[ch];
  if (!Array.isArray(list) || list.length === 0) return null;
  if (!hostKey || hostKey === 'all') return list[0];
  for (const rel of list) {
    if (isReleaseCompatibleWithHost(rel, hostKey)) {
      return rel;
    }
  }
  return null;
}

/**
 * 生成与桌面端 `plugins/text.rs` `capabilities_summary` 100% 一致的三语能力与接入位置描述。
 * @param {{ provides?: Record<string, any> | null; ops: string[] }} release
 * @param {'en' | 'zh' | 'zh-hant'} lang
 */
export function deriveCapabilitiesSummary(release, lang) {
  /** @type {string[]} */
  const labels = [];
  const push = (/** @type {string} */ item) => {
    if (!labels.includes(item)) labels.push(item);
  };
  const t = (/** @type {string} */ en, /** @type {string} */ zh, /** @type {string} */ zhHant) =>
    lang === 'zh' ? zh : lang === 'zh-hant' ? zhHant : en;

  const p = release.provides ?? null;
  const ops = Array.isArray(release.ops) ? release.ops : [];

  if (p) {
    if (p.video) push(t('Video source', '影视数据源', '影視資料源'));
    if (p.storage) push(t('Browse · Storage', '浏览 · 存储目录', '瀏覽 · 儲存目錄'));
    if (p.generic) {
      const hasLists = Array.isArray(p.generic.lists) && p.generic.lists.length > 0;
      const hasSearch = Boolean(p.generic.hasSearch);
      if (hasLists && hasSearch) {
        push(t('Browse lists · Search', '浏览列表 · 统一搜索', '瀏覽清單 · 統一搜尋'));
      } else if (hasLists) {
        push(t('Browse · Lists', '浏览 · 通用列表', '瀏覽 · 通用清單'));
      } else if (hasSearch) {
        push(t('Browse · Search', '浏览 · 在线搜索', '瀏覽 · 線上搜尋'));
      } else {
        push(t('Generic source', '通用数据源', '通用資料源'));
      }
    }
    if (p.torrent) push(t('Torrent search', '种子搜索', '種子搜尋'));
    if (p.claims) push(t('URL parsing', '网址解析', '網址解析'));
    if (ops.includes('login')) push(t('Account sign-in', '账号登录', '帳號登入'));
  } else {
    for (const op of ops) {
      if (op === 'resolve' || op === 'claims.resolve_url') {
        push(t('URL parsing', '网址解析', '網址解析'));
      } else if (op === 'download' || op === 'key' || op === 'segment') {
        push(t('Custom transfer', '自定义传输', '自訂傳輸'));
      } else if (op === 'login') {
        push(t('Account sign-in', '账号登录', '帳號登入'));
      } else if (op === 'browse' || op === 'generic.list') {
        push(t('Guided browse', '分步浏览', '分步瀏覽'));
      } else if (op === 'storage.roots' || op === 'storage.list' || op === 'storage.resolve') {
        push(t('Browse · Storage', '浏览 · 存储目录', '瀏覽 · 儲存目錄'));
      } else if (op === 'search' || op === 'generic.search') {
        push(t('Search', '搜索', '搜尋'));
      }
    }
  }

  return labels.length > 0 ? labels.join(' · ') : '—';
}

/**
 * 生成与桌面端 `i18n.rs`、`plugins/text.rs`、`plugins/confirm.rs` 100% 口径一致的沙盒与权限说明。
 * @param {{ permissions: string[]; ops?: string[] }} release
 * @param {'en' | 'zh' | 'zh-hant'} lang
 */
export function deriveSandboxAndPermissions(release, lang) {
  const t = (/** @type {string} */ en, /** @type {string} */ zh, /** @type {string} */ zhHant) =>
    lang === 'zh' ? zh : lang === 'zh-hant' ? zhHant : en;

  const perms = Array.isArray(release.permissions) ? release.permissions : [];
  const sandboxed = !perms.includes('browser-cookies');

  const osBadges = sandboxed
    ? [
        { os: 'macOS', label: 'macOS Seatbelt' },
        { os: 'Linux', label: 'Linux Landlock' },
        { os: 'Windows', label: 'Windows Low-IL Job' },
      ]
    : [
        { os: 'macOS', label: t('macOS · No FS sandbox', 'macOS · 无文件沙盒', 'macOS · 無檔案沙箱') },
        { os: 'Linux', label: t('Linux · No FS sandbox', 'Linux · 无文件沙盒', 'Linux · 無檔案沙箱') },
        { os: 'Windows', label: t('Windows · Job Object tree', 'Windows · Job Object 托管', 'Windows · Job Object 託管') },
      ];

  const statusBadge = sandboxed
    ? t('OS Sandboxed', 'OS 沙盒隔离', 'OS 沙箱隔離')
    : t('No sandbox · browser sign-in access required', '未隔离 · 需读取浏览器登录信息', '未隔離 · 需讀取瀏覽器登入資訊');

  const isolationSummary = sandboxed
    ? t(
        'Sandboxed · macOS Seatbelt / Linux Landlock / Windows Restricted Token + Job Object',
        '隔离 · macOS Seatbelt / Linux Landlock / 受限令牌 + Job Object',
        '隔離 · macOS Seatbelt / Linux Landlock / 受限權杖 + Job Object',
      )
    : t(
        'No sandbox · browser sign-in access required',
        '未隔离 · 需读取浏览器登录信息',
        '未隔離 · 需讀取瀏覽器登入資訊',
      );

  const isolationNote = sandboxed
    ? t(
        'Read-only runtime and package; write access strictly confined to its isolated data/cache slot plus outbound IP network.',
        '脱离宿主隐私授权链运行：只读运行时与插件包，仅可读写所属隔离数据槽并访问出站网络，无法读取其他账号或个人文件。',
        '脫離主程式隱私授權鏈執行：唯讀執行階段與外掛套件，僅可讀寫所屬隔離資料槽並存取對外網路，無法讀取其他帳號或個人檔案。',
      )
    : t(
        'Declaring browser-cookies disables the filesystem sandbox even while browser profile reading remains off by default in plugin settings (Windows subprocess trees are still managed via a Job Object).',
        '声明 browser-cookies 权限将关闭该插件进程的文件系统沙盒（即使插件设置中默认不读取浏览器登录信息；Windows 下子进程树仍由 Job Object 托管回收）。',
        '宣告 browser-cookies 權限將關閉該外掛行程的檔案系統沙箱（即使外掛設定中預設關閉瀏覽器登入資料讀取；Windows 下子行程樹仍由 Job Object 託管回收）。',
      );

  const permissionDetails = perms.map((code) => {
    if (code === 'browser-cookies') {
      return {
        code,
        name: t('Read browser sign-in data', '读取浏览器登录信息', '讀取瀏覽器登入資訊'),
        detail: t(
          'Read browser sign-in data, including browser files and keychain access. This disables the sandbox.',
          '读取本机浏览器的登录信息（需访问浏览器数据与钥匙串，此插件不隔离）',
          '讀取本機瀏覽器的登入資訊（需訪問瀏覽器資料與鑰匙圈，此外掛不隔離）',
        ),
        warn: true,
      };
    }
    if (code === 'any-host') {
      return {
        code,
        name: t('Match any host', '匹配任意主机', '匹配任意主機'),
        detail: t(
          'Match URLs on any host using regular expressions',
          '允许按正则匹配不限主机的网址',
          '允許按正則匹配不限主機的網址',
        ),
        warn: false,
      };
    }
    return { code, name: code, detail: code, warn: false };
  });

  const sep = t(', ', '、', '、');
  const permissionsSummary =
    permissionDetails.length === 0
      ? t('None', '无', '無')
      : permissionDetails.map((p) => p.name).join(sep);

  return {
    sandboxed,
    statusBadge,
    osBadges,
    isolationSummary,
    isolationNote,
    permissionsSummary,
    permissionDetails,
  };
}

/**
 * 格式化支持的网站数量描述（对齐桌面端 `plugins/text.rs` `hosts_summary`）。
 * @param {{ hostCount: number; anyHost: boolean; hosts: string[]; provides?: Record<string, any> | null }} release
 * @param {'en' | 'zh' | 'zh-hant'} lang
 */
export function deriveHostsSummary(release, lang) {
  const t = (/** @type {string} */ en, /** @type {string} */ zh, /** @type {string} */ zhHant) =>
    lang === 'zh' ? zh : lang === 'zh-hant' ? zhHant : en;

  const { hostCount, anyHost, hosts } = release;
  if (hostCount === 0 && !anyHost) {
    if (release.provides?.storage) {
      return t('Any user-configured server endpoint', '支持任意自建服务端点', '支援任意自建伺服器端點');
    }
    return '—';
  }
  if (hostCount === 0 && anyHost) {
    return t('Matches URL patterns on any site', '支持匹配规则的任意网站', '支援匹配規則的任意網站');
  }
  if (hostCount <= 4 && !anyHost && hosts.length > 0) {
    return hosts.join(', ');
  }
  if (anyHost) {
    return t(
      `Sites · ${hostCount.toLocaleString('en-US')} plus any-host rules`,
      `支持 ${hostCount.toLocaleString('en-US')} 个网站及任意主机规则`,
      `支援 ${hostCount.toLocaleString('en-US')} 個網站及任意主機規則`,
    );
  }
  return t(
    `Sites · ${hostCount.toLocaleString('en-US')}`,
    `支持 ${hostCount.toLocaleString('en-US')} 个网站`,
    `支援 ${hostCount.toLocaleString('en-US')} 個網站`,
  );
}

/**
 * 格式化字节体积为可读字符串。
 * @param {number} bytes
 */
export function formatByteSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * 将 Unix 秒时间戳格式化为 `YYYY-MM-DD`（UTC 确定性输出，避免服务端/客户端时区漂移）。
 * @param {number} unixSeconds
 */
export function formatUtcDate(unixSeconds) {
  if (!Number.isFinite(unixSeconds) || unixSeconds <= 0) return '—';
  return new Date(unixSeconds * 1000).toISOString().slice(0, 10);
}

/**
 * 格式化协议与运行时简明标签。
 * @param {{ protocol: number; uiVersion: number | null; runtimes: string[]; provides?: Record<string, any> | null }} release
 */
export function formatProtocolRuntimeLabel(release) {
  const parts = [`Protocol v${release.protocol}`];
  const contracts = release.provides ? Object.keys(release.provides) : [];
  if (contracts.length > 0) {
    parts.push(`provides: ${contracts.join(', ')}`);
  } else if (release.uiVersion !== null) {
    parts.push(`UI v${release.uiVersion}`);
  }
  const rtLabels = (release.runtimes || ['python']).map((rt) =>
    rt === 'python' ? 'Python 3.13' : rt === 'quickjs' ? 'QuickJS-NG' : rt,
  );
  parts.push(rtLabels.join(' + '));
  return parts.join(' · ');
}

/**
 * 从搜索输入中提取待匹配的网址主机名（若输入为 `http://` 或 `https://` 网址）。
 * @param {string} rawQuery
 * @returns {string | null}
 */
export function parseQueryHostname(rawQuery) {
  const trimmed = String(rawQuery ?? '').trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.hostname ? parsed.hostname.toLowerCase().replace(/\.+$/, '') : null;
  } catch {
    return null;
  }
}

/**
 * 按桌面端 `HostPattern` 精确/通配规则匹配主机名：
 * - `"*.example.com"` 仅匹配 `example.com` 的各级严格子域（如 `www.example.com`、`a.b.example.com`），不匹配 `example.com` 自身；
 * - `"example.com"` 仅精确匹配 `example.com`（不匹配 `gist.example.com` 或 `www.example.com`）。
 * @param {string} hostname
 * @param {string[]} searchHostPatterns
 */
export function matchesPluginDomain(hostname, searchHostPatterns) {
  const cleanHost = hostname.toLowerCase().replace(/\.+$/, '');
  if (!cleanHost) return false;
  for (const rawPattern of searchHostPatterns) {
    const pat = rawPattern.toLowerCase().replace(/\.+$/, '');
    if (!pat) continue;
    if (pat.startsWith('*.')) {
      const suffix = pat.slice(1); // ".example.com"
      if (cleanHost.length > suffix.length && cleanHost.endsWith(suffix)) {
        return true;
      }
    } else if (cleanHost === pat) {
      return true;
    }
  }
  return false;
}

/**
 * 由 `src/data/plugins-index.json` 构建完整目录条目数组。
 * @param {{ repository?: string; generatedAt: number; plugins: any[] }} indexDoc
 */
export function buildDirectoryEntries(indexDoc) {
  const repo = indexDoc.repository || DEFAULT_PLUGINS_REPO;
  const rawPlugins = Array.isArray(indexDoc.plugins) ? [...indexDoc.plugins] : [];

  rawPlugins.sort((a, b) => {
    const idxA = PREFERRED_DISPLAY_ORDER.indexOf(a.id);
    const idxB = PREFERRED_DISPLAY_ORDER.indexOf(b.id);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return String(a.id).localeCompare(String(b.id));
  });

  return rawPlugins.map((plugin) => {
    const primary = plugin.channels[plugin.defaultChannel][0];
    const visual = PLUGIN_VISUAL_META[plugin.id] ?? { badge: derivePluginBadge(plugin.id), iconPath: null, detailRoute: null };
    const enrichment = PLUGIN_ENRICHMENT[plugin.id] ?? {
      aliases: [],
      highlights: { en: [], zh: [], 'zh-hant': [] },
    };
    const deepLinkRes = buildSolenPluginDeepLink(plugin.id, repo);

    /** @type {Array<{ channel: string; release: any }>} */
    const allReleases = [];
    const channelNames = Object.keys(plugin.channels);
    channelNames.sort((a, b) => (a === plugin.defaultChannel ? -1 : b === plugin.defaultChannel ? 1 : a.localeCompare(b)));
    for (const chName of channelNames) {
      for (const rel of plugin.channels[chName]) {
        allReleases.push({ channel: chName, release: rel });
      }
    }

    const searchText = [
      plugin.id,
      plugin.nameI18n.en,
      plugin.nameI18n['zh-Hans'],
      plugin.nameI18n['zh-Hant'],
      plugin.descriptionI18n.en,
      plugin.descriptionI18n['zh-Hans'],
      plugin.descriptionI18n['zh-Hant'],
      ...(primary.runtimes || []),
      ...(primary.permissions || []),
      ...(primary.provides ? Object.keys(primary.provides) : []),
      primary.follow || '',
      ...enrichment.aliases,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    return {
      id: plugin.id,
      author: plugin.author,
      badge: visual.badge,
      iconPath: visual.iconPath,
      detailRoute: visual.detailRoute,
      defaultChannel: plugin.defaultChannel,
      channelNames,
      readmeUrl: plugin.readmeUrl,
      sourceUrl: plugin.sourceUrl,
      deepLink: deepLinkRes.ok ? deepLinkRes.deepLink : `solen://plugins?id=${encodeURIComponent(plugin.id)}`,
      nameI18n: plugin.nameI18n,
      descriptionI18n: plugin.descriptionI18n,
      highlights: enrichment.highlights,
      primaryRelease: primary,
      channels: plugin.channels,
      allReleases,
      history: plugin.history,
      searchHosts: plugin.searchHosts || [],
      searchText,
    };
  });
}

/**
 * 执行关键词/网址 + 契约能力 + 沙盒权限 + 宿主版本四维联合过滤。
 * @param {ReturnType<typeof buildDirectoryEntries>} entries
 * @param {{
 *   query?: string;
 *   capability?: 'all' | 'storage' | 'generic' | 'claims';
 *   isolation?: 'all' | 'sandboxed' | 'browser-cookies';
 *   hostVersion?: 'all' | '0.7.12' | '0.7.2' | '0.7.1' | '0.6.1';
 * }} [filters]
 */
export function filterDirectoryEntries(entries, filters = {}) {
  const rawQuery = String(filters.query ?? '').trim();
  const queryLower = rawQuery.toLowerCase();
  const queryHost = parseQueryHostname(rawQuery);
  const capability = filters.capability || 'all';
  const isolation = filters.isolation || 'all';
  const hostVersion = filters.hostVersion || 'all';

  /** @type {Array<{ entry: (typeof entries)[number]; matchedRelease: any }>} */
  const results = [];

  for (const entry of entries) {
    const compatRelease = selectCompatibleRelease(entry, hostVersion);
    if (!compatRelease) continue;

    if (!matchesCapabilityFilter(compatRelease, capability)) {
      continue;
    }

    const isSandboxed = !compatRelease.permissions.includes('browser-cookies');
    if (isolation === 'sandboxed' && !isSandboxed) continue;
    if (isolation === 'browser-cookies' && isSandboxed) continue;

    if (queryLower) {
      if (queryHost) {
        const domainHit = matchesPluginDomain(queryHost, entry.searchHosts);
        if (!domainHit) continue;
      } else {
        const tokens = queryLower.split(/\s+/).filter(Boolean);
        const allMatched = tokens.every(
          (tok) =>
            entry.searchText.includes(tok) ||
            entry.searchHosts.some((domain) => domain.includes(tok)),
        );
        if (!allMatched) continue;
      }
    }

    results.push({ entry, matchedRelease: compatRelease });
  }

  return results;
}
