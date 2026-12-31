// Move the local-client UI sprites out of data/assets.json (docs/ASSETS.md): a published manifest lists only the
// files tools/fetch-assets.mjs downloads — never /assets/local/ paths (public/assets/local belongs to
// tools/local-extract). The sprites stay usable: they live in data/local-assets.json group 'ui/local' and
// ui/assetUrls.js uiUrl falls back to it. Idempotent: a second run reports "already migrated".
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetsPath = path.join(root, 'data/assets.json');
const localPath = path.join(root, 'data/local-assets.json');
const assets = JSON.parse(fs.readFileSync(assetsPath, 'utf8'));
const local = JSON.parse(fs.readFileSync(localPath, 'utf8'));
local.groups ??= {};

/** PNG width/height from the IHDR chunk (all local UI sprites are PNG). */
function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

const moved = {};
let dropped = 0;
for (const [key, url] of Object.entries(assets.ui || {})) {
  if (typeof url !== 'string' || !url.startsWith('/assets/local/')) continue;
  const file = path.join(root, 'public', url);
  const rec = { path: url, kind: 'Sprite' };
  if (fs.existsSync(file)) Object.assign(rec, pngSize(file));
  moved[key] = rec;
  delete assets.ui[key];
  dropped++;
}
if (dropped) {
  const group = { ...(local.groups['ui/local'] || {}), ...moved };
  local.groups['ui/local'] = group;
  assets.stats = { ...(assets.stats || {}), ui: Object.keys(assets.ui).length };
  local.count = Object.values(local.groups).reduce((n, g) => n + Object.keys(g).length, 0);
  fs.writeFileSync(assetsPath, JSON.stringify(assets, null, 2) + '\n');
  fs.writeFileSync(localPath, JSON.stringify(local));
}
console.log(dropped ? `moved ${dropped} local UI sprites to data/local-assets.json group ui/local` : 'already migrated');
