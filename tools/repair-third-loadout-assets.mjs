// Register Medic Amiya (the season's chess_char_5_26 template) and newly exposed module icons through the
// existing asset pipeline.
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

const root = fileURLToPath(new URL('../', import.meta.url));
const read = async rel => JSON.parse(await fs.readFile(path.join(root, rel), 'utf8'));
const current = await read('data/assets.json');
const chess = await read('data/versions/act3autochess-v3_1/chess.json');
const amiya = Object.values(chess).find(c => c.charId === 'char_1037_amiya3');
if (!amiya) throw new Error('Rebuild third-season modules first');
const { audioData, modelsData, charword } = await loadIndexes(root, { offline:true, log:() => {} });
const [assets07, ops03, enemies05, maps05] = await Promise.all(['07-assets', '03-operators', '05-enemies', '05-maps'].map(n => read('docs/research/' + n + '.json')));
const moduleTypes = [...new Set(Object.values(chess).flatMap(c => (c.modules || []).map(m => m.typeIcon)).filter(Boolean))];
const plan = buildPlan({ assets07, ops03, enemies05, maps05, modelsData, charword, audio:indexAudio(audioData), extraOperators:{ [amiya.charId]:amiya }, moduleTypes });
// This template starts at E2: request its actual art rather than the nonexistent E0/E1 file.
plan.template.chars[amiya.charId].portrait = plan.template.chars[amiya.charId].portraitE2;
const template = {
  chars:{ [amiya.charId]:plan.template.chars[amiya.charId] },
  skills:Object.fromEntries(amiya.skills.map(s => [s.iconId, plan.template.skills[s.iconId]])),
  skillsById:Object.fromEntries(amiya.skills.map(s => [s.skillId, s.iconId])),
  modules:Object.fromEntries(moduleTypes.filter(id => !current.modules?.[id]).map(id => [id, plan.template.modules[id]])),
};
const models = new Map([...plan.models].filter(([key]) => key.includes(amiya.charId)));
const assets = path.join(root, 'public/assets');
const dl = new Downloader({ root:assets, ledgerPath:path.join(root, '.cache/assets-ledger.json'), concurrency:4, retries:1, timeoutMs:15000, keepExisting:true, source:'direct' });
await dl.loadLedger();
await downloadLeaves(collectLeaves(template), dl, assets, 'third loadout assets');
const spine = await processModels(models, { root:assets, dl, cachePath:path.join(root, '.cache/spine-info.json'), writable:rel => dl.written.has(rel) });
const resolved = resolveTemplate(template, { root:assets, spine:spine.entries, sourceOf:rel => dl.ledger.files[rel]?.url });
const entry = resolved.value.chars?.[amiya.charId];
// Amiya's story-form templates start at E2: the official art dump has one picture set only (E0/E1 files absent).
if (entry && !entry.avatar) entry.avatar = entry.avatarE2;
if (entry && !entry.portrait) entry.portrait = entry.portraitE2;
if (!entry?.avatar || !entry?.portrait || !entry?.spine?.front) throw new Error('Medic Amiya assets are incomplete');
const { version, hash:_hash, generator, stats, ...previous } = current;
const body = addManifestEntries(previous, resolved.value);
const updatedStats = { ...stats, chars:Object.keys(body.chars).length,
  charsWithBack:Object.values(body.chars).filter(c => c.spine?.back).length,
  skills:Object.keys(body.skills).length, modules:Object.keys(body.modules).length };
await fs.writeFile(path.join(root, 'data/assets.json'), JSON.stringify({ version, hash:contentHash(body), generator, stats:updatedStats, ...body }, null, 2) + '\n');
console.log('Registered Medic Amiya, her skill icons and missing module icons');