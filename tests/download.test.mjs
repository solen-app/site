import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { download, resolveDownloadTarget } from '../delivery/download.js';

const SAMPLE_RELEASE = {
  version: '0.7.9',
  date: '2026-12-23',
  files: {
    macos: {
      name: 'Solen_0.7.9_aarch64.dmg',
      bytes: 16,
      sha256: '1'.repeat(64),
      signature: {
        name: 'Solen_0.7.9_aarch64.dmg.minisig',
        bytes: 12,
        sha256: '2'.repeat(64),
      },
    },
    windows: {
      name: 'solen_0.7.9_x64-setup.exe',
      bytes: 20,
      sha256: '3'.repeat(64),
      signature: {
        name: 'solen_0.7.9_x64-setup.exe.minisig',
        bytes: 14,
        sha256: '4'.repeat(64),
      },
    },
    'windows-portable': {
      name: 'solen_0.7.9_x64.zip',
      bytes: 24,
      sha256: '5'.repeat(64),
      signature: {
        name: 'solen_0.7.9_x64.zip.minisig',
        bytes: 14,
        sha256: '6'.repeat(64),
      },
    },
    linux: {
      name: 'solen_0.7.9_amd64.deb',
      bytes: 28,
      sha256: '7'.repeat(64),
      signature: {
        name: 'solen_0.7.9_amd64.deb.minisig',
        bytes: 14,
        sha256: '8'.repeat(64),
      },
    },
  },
};

describe('resolveDownloadTarget whitelist for installers and .minisig', () => {
  it('resolves platform aliases, .minisig aliases, and exact published filenames', () => {
    const mac = resolveDownloadTarget('macos', SAMPLE_RELEASE);
    assert.deepEqual(mac, {
      platform: 'macos',
      kind: 'installer',
      name: 'Solen_0.7.9_aarch64.dmg',
      bytes: 16,
      source: 'https://github.com/solen-app/solen/releases/download/v0.7.9/Solen_0.7.9_aarch64.dmg',
      contentType: 'application/octet-stream',
    });

    const macSig = resolveDownloadTarget('macos.minisig', SAMPLE_RELEASE);
    assert.deepEqual(macSig, {
      platform: 'macos',
      kind: 'signature',
      name: 'Solen_0.7.9_aarch64.dmg.minisig',
      bytes: 12,
      source: 'https://github.com/solen-app/solen/releases/download/v0.7.9/Solen_0.7.9_aarch64.dmg.minisig',
      contentType: 'text/plain; charset=utf-8',
    });

    const exactInstaller = resolveDownloadTarget('solen_0.7.9_x64-setup.exe', SAMPLE_RELEASE);
    assert.equal(exactInstaller?.platform, 'windows');
    assert.equal(exactInstaller?.kind, 'installer');

    const exactSig = resolveDownloadTarget('solen_0.7.9_x64-setup.exe.minisig', SAMPLE_RELEASE);
    assert.equal(exactSig?.platform, 'windows');
    assert.equal(exactSig?.kind, 'signature');
  });

  it('rejects unknown assets, older versions, and traversal attempts', () => {
    for (const bad of [
      '',
      '../etc/passwd',
      'Solen_0.7.8_aarch64.dmg',
      'SHA256SUMS',
      'macos%2eminisig',
      'foo/bar',
      'windows.exe',
    ]) {
      assert.equal(resolveDownloadTarget(bad, SAMPLE_RELEASE), null, bad);
    }
  });
});

describe('download edge mirror for installers and .minisig', () => {
  it('streams .minisig via single allowed redirect and validates length and content-type', async () => {
    const sigPayload = new TextEncoder().encode('minisig-data'); // 12 bytes
    const res = await download(
      new Request('https://solenapp.org/dl/macos.minisig'),
      'macos.minisig',
      SAMPLE_RELEASE,
      {
        fetchImpl: async (input, init) => {
          assert.equal(init?.redirect, 'manual');
          const url = String(input);
          if (url.startsWith('https://github.com/')) {
            return new Response(null, {
              status: 302,
              headers: { location: 'https://release-assets.githubusercontent.com/sig' },
            });
          }
          return new Response(sigPayload, {
            status: 200,
            headers: {
              'content-type': 'application/octet-stream',
              'content-length': String(sigPayload.byteLength),
              'accept-ranges': 'bytes',
            },
          });
        },
      },
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(res.headers.get('content-disposition'), 'attachment; filename="Solen_0.7.9_aarch64.dmg.minisig"');
    assert.equal(await res.text(), 'minisig-data');
  });

  it('forwards Range requests and blocks untrusted redirect hosts', async () => {
    const chunk = new Uint8Array([1, 2, 3, 4]);
    const ranged = await download(
      new Request('https://solenapp.org/dl/macos', {
        headers: { Range: 'bytes=0-3' },
      }),
      'macos',
      SAMPLE_RELEASE,
      {
        fetchImpl: async (_input, init) => {
          const headers = new Headers(init?.headers);
          assert.equal(headers.get('range'), 'bytes=0-3');
          return new Response(chunk, {
            status: 206,
            headers: {
              'content-type': 'application/octet-stream',
              'content-length': '4',
              'content-range': 'bytes 0-3/16',
              'accept-ranges': 'bytes',
            },
          });
        },
      },
    );
    assert.equal(ranged.status, 206);
    assert.equal(ranged.headers.get('content-range'), 'bytes 0-3/16');
    assert.deepEqual(new Uint8Array(await ranged.arrayBuffer()), chunk);

    // 恶意重定向到非白名单主机必须返回 502
    const blocked = await download(
      new Request('https://solenapp.org/dl/macos.minisig'),
      'macos.minisig',
      SAMPLE_RELEASE,
      {
        fetchImpl: async () =>
          new Response(null, {
            status: 302,
            headers: { location: 'https://evil.example.com/spoof.minisig' },
          }),
      },
    );
    assert.equal(blocked.status, 502);

    // 大小写混合的 Text/HTML 错误页必须拦截为 502，且 404/405 带安全响应头
    const htmlPage = await download(
      new Request('https://solenapp.org/dl/macos.minisig'),
      'macos.minisig',
      SAMPLE_RELEASE,
      {
        fetchImpl: async () =>
          new Response('<html>err</html>', {
            status: 200,
            headers: { 'content-type': 'Text/HTML; charset=utf-8', 'content-length': '16' },
          }),
      },
    );
    assert.equal(htmlPage.status, 502);

    const notFound = await download(new Request('https://solenapp.org/dl/unknown'), 'unknown', SAMPLE_RELEASE);
    assert.equal(notFound.status, 404);
    assert.equal(notFound.headers.get('cache-control'), 'no-store');
    assert.equal(notFound.headers.get('x-content-type-options'), 'nosniff');
  });
});
