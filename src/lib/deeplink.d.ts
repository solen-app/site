export declare const BADGE_SVG_URL: string;
export declare const MAX_TARGET_URL_LENGTH: number;

export type TargetValidationError =
  | 'empty'
  | 'too_long'
  | 'control_chars'
  | 'invalid_url'
  | 'protocol_not_https'
  | 'credentials_not_allowed';

export type TargetValidationResult =
  | { ok: true; normalizedUrl: string }
  | { ok: false; reason: TargetValidationError };

export type DeepLinkResult =
  | { ok: true; normalizedUrl: string; deepLink: string }
  | { ok: false; reason: TargetValidationError };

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
export declare function generateBadgeSnippets(
  rawUrl: string,
  options?: { alt?: string; badgeUrl?: string },
): BadgeSnippetsResult;
export declare function detectBrowserFromUA(userAgent: string): 'chrome' | 'edge' | 'firefox' | null;
