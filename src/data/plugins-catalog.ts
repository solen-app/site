import pluginsIndex from './plugins-index.json';
import {
  buildDirectoryEntries,
  deriveSandboxAndPermissions,
  formatProtocolRuntimeLabel,
} from '../lib/plugins-directory';
import type { Lang } from './site';

export interface OfficialPluginItem {
  id: string;
  name: Record<Lang, string>;
  badge: string;
  iconPath: string | null;
  status: 'available';
  versionLabel: Record<Lang, string>;
  sandboxed: boolean;
  sandboxBadge: Record<Lang, string>;
  permissionsLabel: Record<Lang, string>;
  protocolLabel: string;
  minHostVersion: string;
  summary: Record<Lang, string>;
  highlights: Record<Lang, string[]>;
  href: (basePluginsPath: string, repoUrl: string) => string;
  external: boolean;
  actionLabel: Record<Lang, string>;
}

const directoryEntries = buildDirectoryEntries(pluginsIndex);

export const OFFICIAL_PLUGINS: OfficialPluginItem[] = directoryEntries.map((entry) => {
  const rel = entry.primaryRelease;
  const sbEn = deriveSandboxAndPermissions(rel, 'en');
  const sbZh = deriveSandboxAndPermissions(rel, 'zh');
  const sbHant = deriveSandboxAndPermissions(rel, 'zh-hant');
  const minVer = rel.minSolenVersion ? `${rel.minSolenVersion}+` : '0.6.0+';
  const channelNoteEn = entry.channelNames.length > 1 ? ` (${entry.channelNames.join(' / ')})` : '';
  const versionTextEn = rel.follow
    ? `v${rel.version} · Follows ${rel.follow}${channelNoteEn}`
    : `v${rel.version}`;
  const versionTextZh = rel.follow
    ? `v${rel.version} · 自动跟进 ${rel.follow}${channelNoteEn}`
    : `v${rel.version}`;
  const versionTextHant = rel.follow
    ? `v${rel.version} · 自動跟進 ${rel.follow}${channelNoteEn}`
    : `v${rel.version}`;

  return {
    id: entry.id,
    name: {
      en: entry.nameI18n.en,
      zh: entry.nameI18n['zh-Hans'],
      'zh-hant': entry.nameI18n['zh-Hant'],
    },
    badge: entry.badge,
    iconPath: entry.iconPath,
    status: 'available',
    versionLabel: {
      en: versionTextEn,
      zh: versionTextZh,
      'zh-hant': versionTextHant,
    },
    sandboxed: sbEn.sandboxed,
    sandboxBadge: {
      en: sbEn.sandboxed
        ? 'macOS Seatbelt · Linux Landlock · Windows Low-IL Job'
        : sbEn.statusBadge,
      zh: sbZh.sandboxed
        ? 'macOS Seatbelt · Linux Landlock · Windows Low-IL Job'
        : sbZh.statusBadge,
      'zh-hant': sbHant.sandboxed
        ? 'macOS Seatbelt · Linux Landlock · Windows Low-IL Job'
        : sbHant.statusBadge,
    },
    permissionsLabel: {
      en: `Access: ${sbEn.permissionsSummary}`,
      zh: `权限：${sbZh.permissionsSummary}`,
      'zh-hant': `權限：${sbHant.permissionsSummary}`,
    },
    protocolLabel: formatProtocolRuntimeLabel(rel),
    minHostVersion: minVer,
    summary: {
      en: entry.descriptionI18n.en,
      zh: entry.descriptionI18n['zh-Hans'],
      'zh-hant': entry.descriptionI18n['zh-Hant'],
    },
    highlights: entry.highlights,
    href: (base) => (entry.detailRoute ? `${base}${entry.detailRoute}` : `${base}#${entry.id}`),
    external: false,
    actionLabel: entry.detailRoute
      ? {
          en: 'Setup & permissions',
          zh: '安装与权限说明',
          'zh-hant': '安裝與權限說明',
        }
      : {
          en: 'Versions & SHA-256',
          zh: '版本与校验详情',
          'zh-hant': '版本與校驗詳情',
        },
  };
});
