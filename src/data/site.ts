export type Lang = 'en' | 'zh';
export type PageKey = 'home' | 'download' | 'guide' | 'plugins' | 'privacy';

export const RELEASE = {
  version: '0.6.0',
  tag: 'v0.6.0',
  date: '2026-12-08',
  repoUrl: 'https://github.com/solen-app/solen',
  pluginsRepoUrl: 'https://github.com/solen-app/plugins',
  releasesUrl: 'https://github.com/solen-app/solen/releases/tag/v0.6.0',
  latestReleaseUrl: 'https://github.com/solen-app/solen/releases/latest',
  wingetPrUrl: 'https://github.com/microsoft/winget-pkgs/pull/499938',
  hsM3u8Url: 'https://github.com/x-haose/hs-m3u8',
  trackerslistUrl: 'https://github.com/ngosang/trackerslist',
  verifyCmd: 'shasum -a 256 -c SHA256SUMS --ignore-missing',
  platforms: {
    mac: {
      id: 'mac',
      name: 'macOS',
      arch: 'Apple Silicon (aarch64)',
      minOs: 'macOS 11+',
      filename: 'Solen_0.6.0_aarch64.dmg',
      ext: '.dmg',
      url: 'https://github.com/solen-app/solen/releases/download/v0.6.0/Solen_0.6.0_aarch64.dmg',
      cmd: 'brew install --cask solen-app/tap/solen',
      pkgManager: 'Homebrew',
      dataDir: '~/Library/Application Support/solen',
      legacyDir: '~/Library/Application Support/hs-dlx',
    },
    win: {
      id: 'win',
      name: 'Windows',
      arch: 'x64 (64-bit)',
      minOs: 'Windows 10 / 11',
      filename: 'solen_0.6.0_x64-setup.exe',
      ext: '.exe',
      url: 'https://github.com/solen-app/solen/releases/download/v0.6.0/solen_0.6.0_x64-setup.exe',
      cmd: 'winget install Solen.Solen',
      pkgManager: 'WinGet',
      dataDir: '%USERPROFILE%\\Solen\\data',
      legacyDir: '%APPDATA%\\hs-dlx',
    },
    linux: {
      id: 'linux',
      name: 'Linux',
      arch: 'amd64 (.deb)',
      minOs: 'Ubuntu 24.04+',
      filename: 'solen_0.6.0_amd64.deb',
      ext: '.deb',
      url: 'https://github.com/solen-app/solen/releases/download/v0.6.0/solen_0.6.0_amd64.deb',
      cmd: 'sudo apt install ./solen_0.6.0_amd64.deb',
      pkgManager: 'APT',
      dataDir: '~/.local/share/solen',
      legacyDir: '~/.local/share/hs-dlx',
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
    { key: 'home', label: 'Overview', href: '/' },
    { key: 'download', label: 'Download', href: '/download' },
    { key: 'guide', label: 'Guide', href: '/guide' },
    { key: 'plugins', label: 'Plugins', href: '/plugins' },
    { key: 'privacy', label: 'Privacy', href: '/privacy' },
  ],
  zh: [
    { key: 'home', label: '概览', href: '/zh' },
    { key: 'download', label: '下载安装', href: '/zh/download' },
    { key: 'guide', label: '使用说明', href: '/zh/guide' },
    { key: 'plugins', label: '插件机制', href: '/zh/plugins' },
    { key: 'privacy', label: '隐私与联网', href: '/zh/privacy' },
  ],
};

export const UI_STRINGS: Record<Lang, {
  eclipse: string;
  bloodMoon: string;
  copy: string;
  copied: string;
  menu: string;
  close: string;
  footerTagline: string;
  colProduct: string;
  colSource: string;
  colTrust: string;
  licenseNote: string;
  zeroTelemetry: string;
}> = {
  en: {
    eclipse: 'Eclipse',
    bloodMoon: 'Blood Moon',
    copy: 'Copy',
    copied: 'Copied',
    menu: 'Menu',
    close: 'Close',
    footerTagline: 'Native desktop downloader built in Rust and rendered on the GPU. Engineered for complex web video and HLS streams while unifying segmented HTTP, BitTorrent, and cloud offload.',
    colProduct: 'Application',
    colSource: 'Source Code',
    colTrust: 'Specs & Privacy',
    licenseNote: 'MIT License · solenapp.org · solen.sh',
    zeroTelemetry: 'No telemetry · Apple Developer ID notarized on macOS · Minisign-verified updates',
  },
  zh: {
    eclipse: '日蚀',
    bloodMoon: '血月',
    copy: '复制',
    copied: '已复制',
    menu: '菜单',
    close: '关闭',
    footerTagline: '基于 Rust 与 GPUI 构建的原生桌面下载器。专注于复杂网页视频与 HLS 流媒体传输，统一支持 HTTP 动态分段、BitTorrent 与云离线取回。',
    colProduct: '应用与说明',
    colSource: '开源仓库',
    colTrust: '协议与隐私',
    licenseNote: 'MIT 开源许可 · solenapp.org · solen.sh',
    zeroTelemetry: '不收集任何使用统计 · macOS 已过 Apple 公证 · 更新包经 minisign 验签',
  },
};
