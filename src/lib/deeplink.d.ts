export declare const BADGE_SVG_URL: string;
export declare const MAX_TARGET_URL_LENGTH: number;
export declare const DEFAULT_PLUGINS_REPO: string;

export type TargetValidationError =
  | 'empty'
  | 'too_long'
  | 'control_chars'
  | 'invalid_url'
  | 'protocol_not_https'
  | 'credentials_not_allowed';

export type PluginDeepLinkError = 'invalid_plugin_id' | 'invalid_repository';

export type TargetValidationResult =
  | { ok: true; normalizedUrl: string }
  | { ok: false; reason: TargetValidationError };

export type DeepLinkResult =
  | { ok: true; normalizedUrl: string; deepLink: string }
  | { ok: false; reason: TargetValidationError };

export type PluginDeepLinkResult =
  | { ok: true; pluginId: string; repository: string; deepLink: string }
  | { ok: false; reason: PluginDeepLinkError };

export type BadgeSnippetsResult =
  | {
      ok: true;
      normalizedUrl: string;
      deepLink: string;
      badgeUrl: string;
      markdown: string;
      html: string;
    }
  | { ok: false; reason: TargetValidationError };

export declare function validateDownloadTarget(rawUrl: string): TargetValidationResult;
export declare function buildSolenDeepLink(rawUrl: string): DeepLinkResult;
export declare function buildSolenPluginDeepLink(
  pluginId: string,
  repository?: string,
): PluginDeepLinkResult;
export declare function generateBadgeSnippets(
  rawUrl: string,
  options?: { alt?: string; badgeUrl?: string },
): BadgeSnippetsResult;
export declare function detectBrowserFromUA(userAgent: string): 'chrome' | 'edge' | 'firefox' | null;
