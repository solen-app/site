export const BADGE_SVG_URL = 'https://solenapp.org/badges/download-with-solen.svg';
export const MAX_TARGET_URL_LENGTH = 2048;
export const DEFAULT_PLUGINS_REPO = 'solen-app/plugins';

const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const REPO_SEGMENT_RE = /^[A-Za-z0-9_.-]{1,100}$/;

/**
 * 校验用于 `solen://` 深链唤起的目标下载链接。
 * 仅允许标准 `https://` 公开链接，拒绝内嵌凭据、控制字符、非 HTTPS 协议与超长地址。
 *
 * @param {string} rawUrl
 * @returns {{ ok: true; normalizedUrl: string } | { ok: false; reason: 'empty' | 'too_long' | 'control_chars' | 'invalid_url' | 'protocol_not_https' | 'credentials_not_allowed' }}
 */
export function validateDownloadTarget(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) {
    return { ok: false, reason: 'empty' };
  }
  if (trimmed.length > MAX_TARGET_URL_LENGTH) {
    return { ok: false, reason: 'too_long' };
  }
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) {
    return { ok: false, reason: 'control_chars' };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'invalid_url' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, reason: 'protocol_not_https' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'credentials_not_allowed' };
  }
  if (!parsed.hostname) {
    return { ok: false, reason: 'invalid_url' };
  }

  return { ok: true, normalizedUrl: parsed.href };
}

/**
 * 构造零静默落盘的 `solen://add?url=...` 深链。
 *
 * @param {string} rawUrl
 */
export function buildSolenDeepLink(rawUrl) {
  const checked = validateDownloadTarget(rawUrl);
  if (!checked.ok) {
    return checked;
  }
  return {
    ok: true,
    normalizedUrl: checked.normalizedUrl,
    deepLink: `solen://add?url=${encodeURIComponent(checked.normalizedUrl)}`,
  };
}

/**
 * @param {string} value
 */
function escapeHtmlAttr(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

/**
 * 生成 Markdown 与 HTML 徽章嵌入代码。
 *
 * @param {string} rawUrl
 * @param {{ alt?: string; badgeUrl?: string }} [options]
 */
export function generateBadgeSnippets(rawUrl, options = {}) {
  const built = buildSolenDeepLink(rawUrl);
  if (!built.ok) {
    return built;
  }
  const alt = (options.alt ?? 'Download with Solen').replace(/[\[\]\r\n]/g, '').trim() || 'Download with Solen';
  const badgeUrl = options.badgeUrl ?? BADGE_SVG_URL;

  const markdown = `[![${alt}](${badgeUrl})](${built.deepLink})`;
  const html = `<a href="${escapeHtmlAttr(built.deepLink)}" rel="noopener"><img src="${escapeHtmlAttr(badgeUrl)}" alt="${escapeHtmlAttr(alt)}" height="36" /></a>`;

  return {
    ok: true,
    normalizedUrl: built.normalizedUrl,
    deepLink: built.deepLink,
    badgeUrl,
    markdown,
    html,
  };
}

/**
 * 构造受控的 `solen://plugins?id=...` 桌面端插件详情查看深链（零静默下载、零自动安装）。
 *
 * @param {string} pluginId
 * @param {string} [repository]
 * @returns {{ ok: true; pluginId: string; repository: string; deepLink: string } | { ok: false; reason: 'invalid_plugin_id' | 'invalid_repository' }}
 */
export function buildSolenPluginDeepLink(pluginId, repository = DEFAULT_PLUGINS_REPO) {
  const id = String(pluginId ?? '').trim();
  if (!PLUGIN_ID_RE.test(id)) {
    return { ok: false, reason: 'invalid_plugin_id' };
  }
  const repo = String(repository ?? DEFAULT_PLUGINS_REPO).trim();
  const segments = repo.split('/');
  if (
    segments.length !== 2 ||
    segments.some((seg) => !REPO_SEGMENT_RE.test(seg) || seg === '.' || seg === '..')
  ) {
    return { ok: false, reason: 'invalid_repository' };
  }
  const params = new URLSearchParams();
  params.set('id', id);
  params.set('repo', repo);
  return {
    ok: true,
    pluginId: id,
    repository: repo,
    deepLink: `solen://plugins?${params.toString()}`,
  };
}

/**
 * 轻量客户端浏览器 UA 识别，仅返回扩展支持的 `chrome` | `edge` | `firefox`，其余回退 `null`。
 *
 * @param {string} userAgent
 * @returns {'chrome' | 'edge' | 'firefox' | null}
 */
export function detectBrowserFromUA(userAgent) {
  const ua = String(userAgent ?? '');
  if (!ua) return null;
  if (/\bEdg(?:A|iOS)?\//i.test(ua)) return 'edge';
  if (/\b(?:Firefox|FxiOS)\//i.test(ua)) return 'firefox';
  if (/\b(?:OPR|Opera|SamsungBrowser|Vivaldi|YaBrowser)\//i.test(ua)) return null;
  if (/\b(?:Chrome|Chromium|CriOS)\//i.test(ua)) return 'chrome';
  return null;
}
