import published from './release.json';

export type Lang = 'en' | 'zh' | 'zh-hant';
export type PageKey = 'home' | 'features' | 'compare' | 'community' | 'about' | 'download' | 'guide' | 'plugins' | 'privacy' | 'code-signing-policy' | 'watch/second-contact' | `extensions/${ExtensionBrowser['id']}`;

export const LANG_META: Record<Lang, {
  htmlLang: string;
  hreflang: string;
  ogLocale: string;
  shortLabel: string;
  nativeLabel: string;
  prefix: string;
}> = {
  en: {
    htmlLang: 'en',
    hreflang: 'en',
    ogLocale: 'en_US',
    shortLabel: 'EN',
    nativeLabel: 'English',
    prefix: '',
  },
  zh: {
    htmlLang: 'zh-CN',
    hreflang: 'zh-Hans',
    ogLocale: 'zh_CN',
    shortLabel: '简',
    nativeLabel: '简体中文',
    prefix: '/zh',
  },
  'zh-hant': {
    htmlLang: 'zh-Hant',
    hreflang: 'zh-Hant',
    ogLocale: 'zh_TW',
    shortLabel: '繁',
    nativeLabel: '繁體中文',
    prefix: '/zh-hant',
  },
};

export function tr<T>(lang: Lang, en: T, zh: T, zhHant: T): T {
  if (lang === 'zh') return zh;
  if (lang === 'zh-hant') return zhHant;
  return en;
}

export function mediaLang(lang: Lang): 'en' | 'zh' {
  return lang === 'en' ? 'en' : 'zh';
}

const repoUrl = 'https://github.com/solen-app/solen';
const tag = `v${published.version}`;
const sourceRoot = `${repoUrl}/releases/download/${tag}`;

const extensionVersion = '1.0.3';
const chromiumZipVersion = '1.0.3';
const extensionRepoUrl = 'https://github.com/solen-app/extension';
export const EXTENSION = {
  version: extensionVersion,
  firefoxVersion: extensionVersion,
  chromiumVersion: chromiumZipVersion,
  repoUrl: extensionRepoUrl,
  source: `${extensionRepoUrl}/tree/v${extensionVersion}`,
  /** 商店过审后填入对应商店 URL，扩展页自动切换为官方商店一键直达主按钮 */
  stores: {
    chrome: 'https://chromewebstore.google.com/detail/solen-browser-extension/coiiepkdgdmgpcjhcnlicfaankpkonli' as string | null,
    edge: 'https://microsoftedge.microsoft.com/addons/detail/ohlknknbajjhbgeinagempjhnpmbpblb' as string | null,
    firefox: 'https://addons.mozilla.org/firefox/addon/46c3d07172764ce0bb5a/' as string | null,
  },
} as const;

export const BROWSERS = [
  { id: 'chrome', name: 'Chrome', address: 'chrome://extensions/', help: 'https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world' },
  { id: 'edge', name: 'Edge', address: 'edge://extensions/', help: 'https://learn.microsoft.com/microsoft-edge/extensions/getting-started/extension-sideloading' },
  { id: 'firefox', name: 'Firefox', address: 'about:addons', help: 'https://support.mozilla.org/kb/find-and-install-add-ons-add-features-to-firefox' },
] as const;
export type ExtensionBrowser = typeof BROWSERS[number];

function installer(platform: keyof typeof published.files) {
  const file = published.files[platform];
  return {
    url: `/dl/${platform}`,
    source: `${sourceRoot}/${file.name}`,
    signature: `/dl/${platform}.minisig`,
    sha256: file.sha256,
    bytes: file.bytes,
  };
}

export const RELEASE = {
  tag,
  date: published.date,
  repoUrl,
  pluginsRepoUrl: 'https://github.com/solen-app/plugins',
  releasesUrl: `${repoUrl}/releases/tag/${tag}`,
  checksumsUrl: `${sourceRoot}/SHA256SUMS`,
  publicKeyUrl: `https://raw.githubusercontent.com/solen-app/solen/${tag}/apps/desktop/update.pub`,
  platforms: {
    mac: {
      ...installer('macos'),
      cmd: 'brew install --cask solen-app/tap/solen',
      dataDir: '~/Library/Application Support/solen',
    },
    win: {
      ...installer('windows'),
      cmd: 'scoop bucket add solen https://github.com/solen-app/scoop-bucket\nscoop install solen/solen',
    },
    portable: installer('windows-portable'),
    linux: {
      ...installer('linux'),
      cmd: `sudo apt install ./${published.files.linux.name}`,
      dataDir: '~/.local/share/solen',
    },
  },
} as const;

export function routePath(lang: Lang, page: PageKey): string {
  const base = page === 'home' ? '' : `/${page}`;
  const prefix = LANG_META[lang].prefix;
  if (prefix) {
    return `${prefix}${base}`;
  }
  return base || '/';
}

export const NAV_ITEMS: Record<Lang, Array<{ key: PageKey; label: string; href: string }>> = {
  en: [
    { key: 'features', label: 'Features', href: '/features' },
    { key: 'compare', label: 'Compare', href: '/compare' },
    { key: 'guide', label: 'Guide', href: '/guide' },
    { key: 'plugins', label: 'Plugins', href: '/plugins' },
    { key: 'community', label: 'Community', href: '/community' },
    { key: 'about', label: 'About', href: '/about' },
  ],
  zh: [
    { key: 'features', label: '功能', href: '/zh/features' },
    { key: 'compare', label: '对比', href: '/zh/compare' },
    { key: 'guide', label: '使用指南', href: '/zh/guide' },
    { key: 'plugins', label: '插件', href: '/zh/plugins' },
    { key: 'community', label: '社区与支持', href: '/zh/community' },
    { key: 'about', label: '关于', href: '/zh/about' },
  ],
  'zh-hant': [
    { key: 'features', label: '功能', href: '/zh-hant/features' },
    { key: 'compare', label: '比較', href: '/zh-hant/compare' },
    { key: 'guide', label: '使用指南', href: '/zh-hant/guide' },
    { key: 'plugins', label: '外掛', href: '/zh-hant/plugins' },
    { key: 'community', label: '社群與支援', href: '/zh-hant/community' },
    { key: 'about', label: '關於', href: '/zh-hant/about' },
  ],
};
