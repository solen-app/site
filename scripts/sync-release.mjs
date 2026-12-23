import { readFileSync, writeFileSync } from 'node:fs';

const release = JSON.parse(readFileSync(0, 'utf8'));
const tag = release.tag_name;
if (release.draft !== false || release.prerelease !== false || !/^v\d+\.\d+\.\d+$/.test(tag) ||
    typeof release.published_at !== 'string' || !Number.isFinite(Date.parse(release.published_at))) {
  throw new Error('Expected a published stable Solen release');
}
const version = tag.slice(1);
const prefix = `https://github.com/solen-app/solen/releases/download/${tag}/`;
const byName = new Map(release.assets.map(asset => [asset.name, asset]));
function asset(name) {
  const file = byName.get(name);
  if (!file || file.state !== 'uploaded' || file.browser_download_url !== prefix + name ||
      !Number.isSafeInteger(file.size) || file.size <= 0 || !/^sha256:[0-9a-f]{64}$/.test(file.digest)) {
    throw new Error(`Incomplete or unexpected release asset: ${name}`);
  }
  return { name, bytes: file.size, sha256: file.digest.slice(7) };
}
const names = {
  macos: `Solen_${version}_aarch64.dmg`,
  windows: `solen_${version}_x64-setup.exe`,
  'windows-portable': `solen_${version}_x64.zip`,
  linux: `solen_${version}_amd64.deb`,
};
const files = {};
for (const [platform, name] of Object.entries(names)) {
  const signature = asset(name + '.minisig');
  files[platform] = { ...asset(name), signature };
}
asset('SHA256SUMS');
const date = new Date(release.published_at).toISOString().slice(0, 10);
const snapshot = { version, date, files };
writeFileSync(new URL('../src/data/release.json', import.meta.url), JSON.stringify(snapshot, null, 2) + '\n');
