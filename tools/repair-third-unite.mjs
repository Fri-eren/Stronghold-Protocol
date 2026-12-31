// tools/repair-third-unite.mjs — the third season's 联防 (unite) plays its own escaped levels.
//
// `config.json`'s `unite.templates` was copied from the earlier seasons: it still named
// `act1autochess_escaped_single` / `_multi`, although the third season ships its own
// `level_act3autochess_escaped_single` / `_multi` and the import already turned them into the wave templates
// `act3autochess_escaped_single` / `_multi` (same placeholder slots N/E/S/T/NF/EF/SF/TF, routes in board
// coordinates with the [9,2] offset). `buildUniteWave` reads the template through `gd.unite.templates`, so the
// season played the first season's escaped composition. This tool points the season at its own templates and marks
// them `kind: 'escaped'` (they were imported with the normal-round kind); nothing else in the template moves.
//
// The two templates have no `kind: 'unite'` map record: the third season's escaped levels are 5x17 field prefabs, not
// the earlier seasons' full 19x21 boards, and a 联防 field is built on the round's own battlefield anyway
// (server/match/unite.js: the escaped map was withdrawn in 0.2.1). `shared/plugins/validate.js` still asks for the
// record, so the two remaining entries stay in tools/versions/<slug>/reference-gaps.json, with the reason in its note.
//
//   node tools/repair-third-unite.mjs            rewrite config.json + waves.json
//   node tools/repair-third-unite.mjs --check    compare only, exit 1 when the files are stale
//
// Idempotent; only `config.unite.templates` and the two templates' `kind` are written.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const UNITE_TEMPLATES = Object.freeze({ 1: 'act3autochess_escaped_single', 2: 'act3autochess_escaped_multi' });
/** The slots `buildUniteWave` routes leaked enemies through (walkers N, flyers NF, tokens T / TF). */
export const REQUIRED_SLOTS = Object.freeze(['N', 'NF']);
/** Walkable gates a route may start on / end at (the 联防 field keeps the round battlefield's tiles). */
const START_GATES = new Set(['tile_start', 'tile_telout']);
const END_GATES = new Set(['tile_end', 'tile_telin']);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'data/versions/act3autochess-v3_1');
const CONFIG = path.join(DIR, 'config.json');
const WAVES = path.join(DIR, 'waves.json');
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
/** The canonical on-disk form the other tools write (JSON.stringify(x, null, 2) + newline). */
const canonical = (value) => JSON.stringify(value, null, 2) + '\n';

/**
 * Why a template cannot be used by buildUniteWave: empty when it can (the placeholder slots exist, every route is
 * inside the 联防 rect, and every WALK point stands on a walkable board tile of every third-season map).
 * @param {object} wave the template
 * @param {object} stages data/stages.json (needs shared/stageVariant to pick the unite arena)
 * @returns {string[]} problems
 */
export function validateUniteTemplate(wave, stages, stageForKind) {
  const problems = [];
  if (!wave) return ['missing wave template'];
  const spawns = Array.isArray(wave.spawns) ? wave.spawns : [];
  const slots = new Set(spawns.map((s) => s && s.slot).filter(Boolean));
  for (const slot of REQUIRED_SLOTS) if (!slots.has(slot)) problems.push('spawns lack the ' + slot + ' placeholder slot');
  if (!Array.isArray(wave.routes) || !wave.routes.length) problems.push('no routes');
  if (String(wave.routeOffset) !== '9,2') problems.push('routes were not offset into board coordinates (routeOffset ' + JSON.stringify(wave.routeOffset) + ')');
  const stageIds = Object.keys(stages || {}).filter((id) => stages[id] && stages[id].rowsByKind);
  for (const id of stageIds) {
    const stage = stageForKind(stages[id], 'unite');
    const at = (p) => (stage.rows[p[0]]?.[p[1]] == null ? null : stage.tiles[stage.rows[p[0]][p[1]]]);
    for (const [i, route] of (wave.routes || []).entries()) {
      const positions = [route.start, route.end, ...(route.checkpoints || [])];
      for (const p of positions) {
        const tile = at(p);
        if (!tile) { problems.push(id + ' route ' + i + ': ' + JSON.stringify(p) + ' is off the unite field'); continue; }
        if (route.motion === 'FLY') continue;
        if (!tile.groundPassable && !(p === route.start || (route.start[0] === p[0] && route.start[1] === p[1])) === false) { /* noop */ }
        const isStart = p[0] === route.start[0] && p[1] === route.start[1];
        const isEnd = p[0] === route.end[0] && p[1] === route.end[1];
        if (!tile.groundPassable && !(isStart && START_GATES.has(tile.tileKey)) && !(isEnd && END_GATES.has(tile.tileKey))) {
          problems.push(id + ' route ' + i + ': ' + JSON.stringify(p) + ' stands on ' + tile.tileKey);
        }
      }
    }
  }
  return problems;
}

/** The intended files: config.json with this season's templates, waves.json with `kind: 'escaped'` on them. */
export function planned(configDoc, wavesDoc) {
  const config = structuredClone(configDoc);
  config.unite = { ...(config.unite || {}), templates: { ...UNITE_TEMPLATES } };
  const waves = structuredClone(wavesDoc);
  for (const id of Object.values(UNITE_TEMPLATES)) if (waves[id]) waves[id] = { ...waves[id], kind: 'escaped' };
  return { config, waves };
}

/** Whether the files already are the planned ones. */
export function isUpToDate(configDoc, wavesDoc) {
  const { config, waves } = planned(configDoc, wavesDoc);
  return canonical(config) === canonical(configDoc) && canonical(waves) === canonical(wavesDoc);
}

async function main() {
  const check = process.argv.slice(2).includes('--check');
  const config = read(CONFIG);
  const waves = read(WAVES);
  for (const id of Object.values(UNITE_TEMPLATES)) if (!waves[id]) throw new Error('missing wave template ' + id);
  const { stageForKind } = await import('../shared/stageVariant.js');
  const stages = read(path.join(DIR, 'stages.json'));
  for (const id of Object.values(UNITE_TEMPLATES)) {
    const problems = validateUniteTemplate(waves[id], stages, stageForKind);
    if (problems.length) throw new Error(id + ' cannot host 联防:\n  ' + problems.slice(0, 8).join('\n  '));
  }
  if (isUpToDate(config, waves)) {
    console.log('third-season unite: already uses ' + Object.values(UNITE_TEMPLATES).join(' / '));
    return;
  }
  if (check) {
    const { config: wantConfig, waves: wantWaves } = planned(config, waves);
    const stale = [];
    if (canonical(wantConfig) !== canonical(config)) stale.push('config.json');
    if (canonical(wantWaves) !== canonical(waves)) stale.push('waves.json');
    console.error('third-season unite is stale: ' + stale.join(', ') + ' (run node tools/repair-third-unite.mjs)');
    process.exitCode = 1;
    return;
  }
  const { config: wantConfig, waves: wantWaves } = planned(config, waves);
  if (canonical(wantConfig) !== canonical(config)) fs.writeFileSync(CONFIG, canonical(wantConfig));
  if (canonical(wantWaves) !== canonical(waves)) fs.writeFileSync(WAVES, canonical(wantWaves));
  console.log('third-season unite: config.unite.templates -> ' + JSON.stringify(UNITE_TEMPLATES) + '; kind escaped on both templates');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) await main();
