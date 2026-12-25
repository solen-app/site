export type CapabilityFilter = 'all' | 'storage' | 'generic' | 'claims';
export type IsolationFilter = 'all' | 'sandboxed' | 'browser-cookies';
export type HostVersionFilter = 'all' | '0.7.12' | '0.7.2' | '0.7.1' | '0.6.1';
export type SiteLang = 'en' | 'zh' | 'zh-hant';
export type ContractRole = 'storage' | 'generic' | 'claims';

export interface I18nTextMap {
  'zh-Hans': string;
  'zh-Hant': string;
  en: string;
}

export interface GenericListMeta {
  id: string;
  title: string;
  titleI18n: I18nTextMap;
  requiresAccount: boolean;
}

export interface NormalizedProvides {
  claims?: {
    version: number;
    anyHost: boolean;
    ask: boolean;
    hostCount: number;
  };
  storage?: {
    version: number;
    accounts: boolean;
  };
  generic?: {
    version: number;
    hasSearch: boolean;
    lists: GenericListMeta[];
  };
  video?: {
    version: number;
    search: boolean;
    browse: boolean;
  };
  torrent?: {
    version: number;
    files: boolean;
  };
}

export interface NormalizedPluginRelease {
  version: string;
  packageVersion: string | null;
  prerelease: boolean;
  commit: string;
  url: string;
  mirrorUrl: string;
  size: number;
  sha256: string;
  wheels: Record<string, { count: number; size: number }>;
  updatedAt: number;
  protocol: 1 | 2 | 3;
  minSolenVersion: string | null;
  uiVersion: 1 | 2 | null;
  ops: string[];
  runtimes: string[];
  permissions: Array<'browser-cookies' | 'any-host'>;
  follow: string | null;
  hasSettings: boolean;
  provides: NormalizedProvides | null;
  hostCount: number;
  anyHost: boolean;
  hosts: string[];
}

export interface PluginHistoryEntry {
  version: string;
  channel: string;
  publishedAt: number;
  summaryI18n: I18nTextMap;
}

export interface DirectoryEntry {
  id: string;
  author: string;
  badge: string;
  iconPath: string | null;
  detailRoute: string | null;
  defaultChannel: string;
  channelNames: string[];
  readmeUrl: string;
  sourceUrl: string;
  deepLink: string;
  nameI18n: I18nTextMap;
  descriptionI18n: I18nTextMap;
  highlights: Record<SiteLang, string[]>;
  primaryRelease: NormalizedPluginRelease;
  channels: Record<string, NormalizedPluginRelease[]>;
  allReleases: Array<{ channel: string; release: NormalizedPluginRelease }>;
  history: PluginHistoryEntry[];
  searchHosts: string[];
  searchText: string;
}

export interface SandboxAndPermissionsView {
  sandboxed: boolean;
  statusBadge: string;
  osBadges: Array<{ os: string; label: string }>;
  isolationSummary: string;
  isolationNote: string;
  permissionsSummary: string;
  permissionDetails: Array<{
    code: string;
    name: string;
    detail: string;
    warn: boolean;
  }>;
}

export declare const HOST_COMPAT_PROFILES: Record<
  HostVersionFilter,
  {
    key: HostVersionFilter;
    solenVersion: string | null;
    maxProtocol: number;
    supportedUiVersions: number[];
    supportedRuntimes: string[];
    knownOps: string[];
    knownPermissions: string[];
    supportedContracts: Record<string, number[]>;
  }
>;

export declare function parseSolenVersion(raw: string | null | undefined): [number, number, number] | null;
export declare function compareVersionTuple(a: [number, number, number], b: [number, number, number]): -1 | 0 | 1;
export declare function derivePluginBadge(pluginId: string): string;
export declare function extractContractRoles(release: {
  provides?: NormalizedProvides | null;
  ops: string[];
}): ContractRole[];
export declare function matchesCapabilityFilter(
  release: { provides?: NormalizedProvides | null; ops: string[] },
  capability: CapabilityFilter,
): boolean;
export declare function isReleaseCompatibleWithHost(
  release: {
    protocol: number;
    minSolenVersion: string | null;
    uiVersion: number | null;
    runtimes: string[];
    provides?: NormalizedProvides | null;
  },
  hostKey: HostVersionFilter,
): boolean;
export declare function selectCompatibleRelease(
  plugin: { defaultChannel: string; channels: Record<string, NormalizedPluginRelease[]> },
  hostKey?: HostVersionFilter,
  channel?: string,
): NormalizedPluginRelease | null;
export declare function deriveCapabilitiesSummary(
  release: { provides?: NormalizedProvides | null; ops: string[] },
  lang: SiteLang,
): string;
export declare function deriveSandboxAndPermissions(
  release: { permissions: string[]; ops?: string[] },
  lang: SiteLang,
): SandboxAndPermissionsView;
export declare function deriveHostsSummary(
  release: {
    hostCount: number;
    anyHost: boolean;
    hosts: string[];
    provides?: NormalizedProvides | null;
  },
  lang: SiteLang,
): string;
export declare function formatByteSize(bytes: number): string;
export declare function formatUtcDate(unixSeconds: number): string;
export declare function formatProtocolRuntimeLabel(release: {
  protocol: number;
  uiVersion: number | null;
  runtimes: string[];
  provides?: NormalizedProvides | null;
}): string;
export declare function parseQueryHostname(rawQuery: string): string | null;
export declare function matchesPluginDomain(hostname: string, searchHosts: string[]): boolean;
export declare function buildDirectoryEntries(indexDoc: {
  repository?: string;
  generatedAt: number;
  plugins: unknown[];
}): DirectoryEntry[];
export declare function filterDirectoryEntries(
  entries: DirectoryEntry[],
  filters?: {
    query?: string;
    capability?: CapabilityFilter;
    isolation?: IsolationFilter;
    hostVersion?: HostVersionFilter;
  },
): Array<{ entry: DirectoryEntry; matchedRelease: NormalizedPluginRelease }>;
