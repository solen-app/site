import published from './release.json';

export type Lang = 'en' | 'zh';
export type PageKey = 'home' | 'features' | 'community' | 'about' | 'download' | 'guide' | 'plugins' | 'privacy' | 'watch/second-contact';

const repoUrl = 'https://github.com/solen-app/solen';
const tag = `v${published.version}`;
const sourceRoot = `${repoUrl}/releases/download/${tag}`;

function installer(platform: keyof typeof published.files) {
  const file = published.files[platform];
  return {
    url: `/dl/${platform}`,
    source: `${sourceRoot}/${file.name}`,
    signature: `${sourceRoot}/${file.name}.minisig`,
    sha256: file.sha256,
    bytes: file.bytes,
  };
}

export const RELEASE = {
  tag,
  extensionUrl: `${repoUrl}/tree/${tag}/extensions/browser`,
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
  if (lang === 'zh') {
    return `/zh${base}`;
  }
  return base || '/';
}

export const NAV_ITEMS: Record<Lang, Array<{ key: PageKey; label: string; href: string }>> = {
  en: [
    { key: 'features', label: 'Features', href: '/features' },
    { key: 'guide', label: 'Guide', href: '/guide' },
    { key: 'plugins', label: 'Plugins', href: '/plugins' },
    { key: 'community', label: 'Community', href: '/community' },
    { key: 'about', label: 'About', href: '/about' },
  ],
  zh: [
    { key: 'features', label: '功能', href: '/zh/features' },
    { key: 'guide', label: '使用指南', href: '/zh/guide' },
    { key: 'plugins', label: '插件', href: '/zh/plugins' },
    { key: 'community', label: '社区与支持', href: '/zh/community' },
    { key: 'about', label: '关于', href: '/zh/about' },
  ],
};
