import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BADGE_SVG_URL,
  buildSolenDeepLink,
  buildSolenPluginDeepLink,
  detectBrowserFromUA,
  generateBadgeSnippets,
  validateDownloadTarget,
} from '../src/lib/deeplink.js';

describe('solen:// deep-link validation and badge generation', () => {
  it('accepts valid https release URLs and encodes query parameters safely', () => {
    const target = 'https://github.com/solen-app/solen/releases/download/v0.7.5/Solen-0.7.5.dmg?ref=readme&v=1';
    const built = buildSolenDeepLink(target);
    assert.equal(built.ok, true);
    if (built.ok) {
      assert.equal(built.normalizedUrl, target);
      assert.equal(built.deepLink, `solen://add?url=${encodeURIComponent(target)}`);
    }

    const snippets = generateBadgeSnippets(target);
    assert.equal(snippets.ok, true);
    if (snippets.ok) {
      assert.equal(snippets.badgeUrl, BADGE_SVG_URL);
      assert.equal(snippets.markdown, `[![Download with Solen](${BADGE_SVG_URL})](${snippets.deepLink})`);
      assert.match(snippets.html, /^<a href="solen:\/\/add\?url=https%3A%2F%2Fgithub\.com/);
      assert.doesNotMatch(snippets.html, /<script/i);
    }
  });

  it('rejects non-https schemes, embedded credentials, whitespace, and oversized URLs', () => {
    const cases = [
      ['', 'empty'],
      ['   ', 'empty'],
      ['http://example.com/file.zip', 'protocol_not_https'],
      ['javascript:alert(1)', 'protocol_not_https'],
      ['file:///etc/passwd', 'protocol_not_https'],
      ['solen://add?url=https://example.com', 'protocol_not_https'],
      ['https://user:pass@example.com/file.zip', 'credentials_not_allowed'],
      ['https://example.com/file with space.zip', 'control_chars'],
      ['https://example.com/\nfoo', 'control_chars'],
      ['not a url', 'control_chars'],
      ['not-a-url', 'invalid_url'],
      ['https://example.com/' + 'a'.repeat(2100), 'too_long'],
    ];

    for (const [input, expectedReason] of cases) {
      const res = validateDownloadTarget(input);
      assert.equal(res.ok, false, `Expected failure for ${input}`);
      if (!res.ok) {
        assert.equal(res.reason, expectedReason, `Input: ${input}`);
      }
    }
  });
});

describe('browser UA detection for extension smart highlight', () => {
  it('identifies Edge, Firefox, and Chrome accurately without misclassifying Chromium forks', () => {
    assert.equal(
      detectBrowserFromUA(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      ),
      'edge',
    );
    assert.equal(
      detectBrowserFromUA(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0',
      ),
      'firefox',
    );
    assert.equal(
      detectBrowserFromUA(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      ),
      'chrome',
    );
    assert.equal(
      detectBrowserFromUA(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
      ),
      null,
    );
    assert.equal(
      detectBrowserFromUA(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/115.0.0.0',
      ),
      null,
    );
    assert.equal(detectBrowserFromUA(''), null);
  });
});

describe('solen://plugins controlled plugin inspection deep links', () => {
  it('builds zero-auto-install plugin detail deep links for valid plugin IDs and repositories', () => {
    const res = buildSolenPluginDeepLink('huggingface');
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.pluginId, 'huggingface');
      assert.equal(res.repository, 'solen-app/plugins');
      assert.equal(res.deepLink, 'solen://plugins?id=huggingface&repo=solen-app%2Fplugins');
      assert.doesNotMatch(res.deepLink, /install|auto|download/i);
    }

    const customRepo = buildSolenPluginDeepLink('yt-dlp', 'example-org/custom-plugins');
    assert.equal(customRepo.ok, true);
    if (customRepo.ok) {
      assert.equal(customRepo.deepLink, 'solen://plugins?id=yt-dlp&repo=example-org%2Fcustom-plugins');
    }
  });

  it('rejects malformed plugin IDs and unsafe repository identifiers', () => {
    for (const badId of ['', 'Uppercase', '../escape', 'a/b', '-leading-dash', 'space id', 'a'.repeat(65)]) {
      const res = buildSolenPluginDeepLink(badId);
      assert.equal(res.ok, false, `Expected failure for pluginId=${badId}`);
      if (!res.ok) assert.equal(res.reason, 'invalid_plugin_id');
    }

    for (const badRepo of ['only-one-part', 'a/b/c', '../plugins', 'owner/..', 'owner/.', 'owner/repo with space']) {
      const res = buildSolenPluginDeepLink('github', badRepo);
      assert.equal(res.ok, false, `Expected failure for repository=${badRepo}`);
      if (!res.ok) assert.equal(res.reason, 'invalid_repository');
    }
  });
});
