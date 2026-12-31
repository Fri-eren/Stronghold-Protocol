// Fill only missing third-season summon presentation entries using the normal asset pipeline.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPlan } from './assets/plan.mjs';
import { loadIndexes } from './assets/cache.mjs';
import { indexAudio } from './assets/audio.mjs';
import { Downloader } from './assets/downloader.mjs';
import { collectLeaves, downloadLeaves, resolveTemplate, contentHash } from './assets/manifest.mjs';
import { processModels } from './assets/spine.mjs';
import { addManifestEntries } from './assets/versions.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = async rel => JSON.parse(await fs.readFile(path.join(root, rel), 'utf8'));
const current = await read('data/assets.json');
const chess = await read('data/versions/act3autochess-v3_1/chess.json');
const ids = [...new Set(Object.values(chess).flatMap(c => c.tokens || []))].filter(id => !current.tokens?.[id]);
if (!ids.length) {
  console.log('All third-season summon presentation entries are registered');
} else {
  const { audioData, modelsData, charword } = await loadIndexes(root, { offline: true, log: () => {} });
  const [assets07, ops03, enemies05, maps05] = await Promise.all([
    '07-assets', '03-operators', '05-enemies', '05-maps',
  ].map(name => read(`docs/research/${name}.json`)));
  const plan = buildPlan({ assets07, ops03, enemies05, maps05, modelsData, charword, audio: indexAudio(audioData), extraTokenIds: ids });
  const template = { tokens: Object.fromEntries(ids.map(id => [id, plan.template.tokens[id]])) };
  const models = new Map([...plan.models].filter(([key]) => ids.some(id => key === `token:${id}`)));
  const assets = path.join(root, 'public/assets');
  const dl = new Downloader({ root: assets, ledgerPath: path.join(root, '.cache/assets-ledger.json'),
    concurrency: 4, retries: 1, timeoutMs: 15000, keepExisting: true, source: 'direct' });
  await dl.loadLedger();
  await downloadLeaves(collectLeaves(template), dl, assets, 'third summon avatars');
  const spine = await processModels(models, { root: assets, dl, cachePath: path.join(root, '.cache/spine-info.json'),
    writable: rel => dl.written.has(rel) });
  const resolved = resolveTemplate(template, { root: assets, spine: spine.entries, sourceOf: rel => dl.ledger.files[rel]?.url });
  for (const id of ids) {
    if (!resolved.value.tokens[id]?.avatar && !resolved.value.tokens[id]?.spine) throw new Error(`No usable presentation asset for ${id}`);
  }
  const { version, hash: _hash, generator, stats, ...previous } = current;
  const body = addManifestEntries(previous, resolved.value);
  const manifest = { version, hash: contentHash(body), generator,
    stats: { ...stats, tokens: Object.keys(body.tokens).length, tokensWithSpine: Object.values(body.tokens).filter(t => t.spine).length }, ...body };
  await fs.writeFile(path.join(root, 'data/assets.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Registered ${ids.length} summon presentation entries: ${ids.join(', ')}`);
}
