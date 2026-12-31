// Copy third-season scene registrations and their exact dependencies from an existing installation.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.resolve(process.argv[2] || path.join(root, '../Stronghold-Protocol'));
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const original = read(path.join(source, 'data/local-assets.json'));
const targetFile = path.join(root, 'data/local-assets.json');
const target = read(targetFile);
const groups = Object.keys(original.groups).filter(k => k.startsWith('scene/act3autochess_'));
if (groups.length !== 30) throw new Error(`Expected 30 third-season scenes, got ${groups.length}`);
const textures = new Set();
let copied = 0;
const copy = entry => {
  if (typeof entry?.path !== 'string' || !entry.path.startsWith('/assets/local/scene/')) throw new Error('Invalid scene asset');
  const from = path.join(source, 'public', entry.path), to = path.join(root, 'public', entry.path);
  if (!fs.existsSync(from)) throw new Error(`Missing source asset: ${from}`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  copied++;
};
for (const group of groups) {
  const entries = original.groups[group];
  const doc = read(path.join(source, 'public', entries.scene.path));
  for (const material of Object.values(doc.materials)) {
    for (const key of ['map', 'normalMap', 'emissionMap', 'glossMap']) if (material[key]) textures.add(material[key]);
  }
  for (const entry of Object.values(entries)) copy(entry);
  target.groups[group] = entries;
}
target.groups['scene/tex'] ||= {};
for (const name of textures) {
  const entry = original.groups['scene/tex'][name];
  if (!entry) throw new Error(`Missing texture registration: ${name}`);
  copy(entry);
  target.groups['scene/tex'][name] = entry;
}
fs.writeFileSync(targetFile, JSON.stringify(target, null, 2) + '\n');
console.log(`Migrated ${groups.length} scenes, ${textures.size} textures, ${copied} files`);
