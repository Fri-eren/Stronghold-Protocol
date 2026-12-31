// Import the Ursus export into the shared UI asset manifest without rebuilding other themes.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [source, voiceDir] = process.argv.slice(2);
if (!source) throw new Error('Usage: node tools/import-ursus-theme.mjs <theme pack directory> [directory of extracted voice WAVs]');

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const manifestPath = path.join(publicDir, 'ui-themes/20261113/manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const group = 'ursus';
const theme = 'ac_n_iron';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const outputPath = url => path.join(publicDir, url.slice(1));
const thumbnail = `preview/theme-library/${theme}-thumb.png`;
const mime = { '.png': 'image/png', '.json': 'application/json', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };
const assets = fs.readdirSync(path.join(source, theme), { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile() && /\.(png|json)$/.test(entry.name))
  .map(entry => path.relative(source, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
  .sort();
if (!assets.includes(`${theme}/index.json`)) throw new Error('Missing Ursus theme index');
assets.push(thumbnail);
function assetRecord(file, url) {
  const bytes = fs.readFileSync(file);
  return { bytes, entry: { url, size: bytes.length, sha256: sha256(bytes), mime: mime[path.extname(file)], group } };
}
const records = assets.map(rel => assetRecord(path.join(source, rel), manifest.art + 'theme-library/' + rel));
const voice = {};
for (const number of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 17, 18, 19, 20, 21]) {
  const id = `CN_${String(number).padStart(3, '0')}`;
  const preview = path.join(source, 'preview/theme-library', `${theme}-${number}.mp3`);
  const usePreview = number <= 3 && fs.existsSync(preview);
  const name = id + (usePreview ? '.mp3' : '.wav');
  const url = `${manifest.art}audio/theme/${theme}/${name}`;
  const previous = manifest.profiles[group]?.voice?.[id];
  const file = usePreview ? preview : voiceDir ? path.join(voiceDir, name) : previous && outputPath(previous);
  if (!file || (!voiceDir && !fs.existsSync(file))) continue;
  const target = usePreview || voiceDir ? url : previous;
  records.push(assetRecord(file, target));
  voice[id] = target;
}

const retained = [];
const newIndices = new Map();
for (const [index, file] of manifest.files.entries()) {
  if (file.group === group) continue;
  newIndices.set(index, retained.length);
  retained.push(file);
}
manifest.files = [...retained, ...records.map(({ entry }) => entry)];
manifest.parts = manifest.parts.filter(part => part.group !== group)
  .map(part => ({ ...part, items: part.items.map(i => newIndices.get(i)) }));
// Keep the profile's screen stylesheets: this import only owns the 'ursus' asset group (textures /
// animations / scene JSON). Replacing `css` with the two shared sheets dropped the whole Ursus scene
// layer (ac-ursus-scene/anim/hud/counter/shop/gtop/banners) from the profile, and the in-match HUD
// rendered as unstyled static nodes (2026-11-29 report).
const screenCss = [
  '/ui-themes/20261113/ursus/css/screens/ac-ursus-theme.css',
  '/ui-themes/20261113/ursus/css/screens/ac-ursus-scene.css',
  '/ui-themes/20261113/ursus/css/screens/ac-ursus-anim.css',
  '/ui-themes/20261113/ursus/css/screens/ac-ursus-hud.css',
  '/ui-themes/20261113/ursus/css/screens/ac-ursus-counter.css',
  '/ui-themes/20261113/ursus/css/screens/ac-ursus-shop.css',
  '/ui-themes/20261113/ursus/css/screens/ac-ursus-cards.css',
  '/ui-themes/20261113/ursus/css/screens/ac-ursus-gtop.css',
  '/ui-themes/20261113/ursus/css/screens/ac-ursus-shop-wire.css',
  '/ui-themes/20261113/ursus/css/screens/ac-ursus-banners.css',
  '/ui-themes/20261113/ursus/css/screens/ac-ursus-plates.css'
];
const previousCss = manifest.profiles[group] && Array.isArray(manifest.profiles[group].css) ? manifest.profiles[group].css : null;
const css = previousCss && previousCss.length
  ? [...previousCss]
  : ['/ui-themes/20261113/picker.css', '/ui-themes/20261113/ursus.css'];
// Always link every screen sheet, even when the profile predates one of them (ac-ursus-cards.css, 2026-11-29).
for (const file of screenCss) if (!css.includes(file)) css.push(file);
manifest.profiles[group] = { groups: ['selector', group], css, voice };

for (const { bytes, entry } of records) {
  const dest = outputPath(entry.url);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, bytes);
}

const partLimit = 512 * 1024;
const packsDir = outputPath(manifest.art + 'packs-v2/');
fs.mkdirSync(packsDir, { recursive: true });
let items = [];
let chunks = [];
let size = 0;
function flush() {
  if (items.length === 0) return;
  const bytes = Buffer.concat(chunks, size);
  const hash = sha256(bytes);
  const url = manifest.art + `packs-v2/${group}-${hash.slice(0, 16)}.bin`;
  fs.writeFileSync(outputPath(url), bytes);
  manifest.parts.push({ group, url, size, sha256: hash, items });
  items = [];
  chunks = [];
  size = 0;
}
for (const [index, { bytes }] of records.entries()) {
  if (size + bytes.length > partLimit) flush();
  items.push(retained.length + index);
  chunks.push(bytes);
  size += bytes.length;
}
flush();
fs.writeFileSync(manifestPath, JSON.stringify(manifest));
console.log(`Imported ${records.length} Ursus files in ${manifest.parts.filter(part => part.group === group).length} verified packs`);
