// tools/repair-third-new-maps.mjs — the V3_1_1 maps the client ships but the season's stage table never listed.
//
// The client's current build (v080, Change 129750 = V3_1_1, and the hot/anon bundle that carries the levels) ships TWELVE
// battle maps: the ten the season table names (m01–m06, m09–m12) plus m07 and m08 — their own level files
// (dyn/gamedata/levels/activities/act3autochess/level_act3autochess_m07(.bytes) / _sub_0[123], and m08's the same), their
// three prefabs each and their scene bundles (scenes/activities/act3autochess/level_act3autochess_m0[78]). The official
// stageDatasDict of both sub-versions still lists ten, so nothing imported m07 / m08: the activity plays without them.
//
// This tool builds their stage records with the same decoder as tools/build-third-maps.mjs
// (tools/third-map-build.mjs, proved byte-identical on the ten existing maps by
// test/content/third-map-build.test.js), adds them to the V3_1_1 stage table in numeric order, and puts them into every
// map pool of that build's modes that already draws the general map set (a pool that contains m06; the training / funny
// modes keep their single map). Enemy placement and the boss arena are the new maps' own
// (`enemy_place_rect` / `boss_enemy_place_rect` / `bossPreviewRows` / `rowsByKind.boss` are decoded from m07 / m08's own
// prefabs, never copied from an old map), and the devices / map characters / special blocks stay owned by
// tools/repair-third-devices.mjs — run it for this build after this tool (it reads the same prefabs' predefines).
//
//   node tools/repair-third-new-maps.mjs            # add / refresh m07, m08 in data/versions/act3autochess-v3_1_1/
//   node tools/repair-third-new-maps.mjs --check    # compare only (exit 1 on drift)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildThirdStage } from './third-map-build.mjs';
import { orderStage } from './repair-third-devices.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** The build these maps belong to (第三期下半). The upper half stays on its ten-map snapshot. */
export const NEW_MAP_VERSION_DIR = 'data/versions/act3autochess-v3_1_1';
export const NEW_MAPS = Object.freeze([
  { id: 'act3autochess_m07', name: '战场#07', weight: 50, after: 'act3autochess_m06' },
  { id: 'act3autochess_m08', name: '战场#08', weight: 50, after: 'act3autochess_m07' },
]);
/** The stage record's fields this tool owns; the devices blocks belong to tools/repair-third-devices.mjs. */
export const OWNED_STAGE_FIELDS = Object.freeze(['id', 'name', 'weight', 'active', 'modes', 'size', 'rows', 'tiles', 'rowsByKind',
  'sceneByKind', 'runes', 'globalBuffs', 'options', 'sourceLayout', 'config', 'partial']);
/** A pool that fields the general map set (it names the last of the ten) also fields the two new maps. */
export const POOL_ANCHOR = 'act3autochess_m06';

/**
 * Plan (and unless `check`, write) the new maps.
 * @param {{ levels?: string, dir?: string, check?: boolean }} [opts]
 * @returns {{ added: string[], stale: Array<{ id: string, field: string }>, pools: string[], warnings: string[] }}
 */
export function planNewMaps({ levels = path.join(ROOT, '../gamedata/client/levels'), dir = path.join(ROOT, NEW_MAP_VERSION_DIR), check = false } = {}) {
  const stagesFile = path.join(dir, 'stages.json');
  const configFile = path.join(dir, 'config.json');
  const stages = JSON.parse(fs.readFileSync(stagesFile, 'utf8'));
  const originalOrder = Object.keys(stages);
  const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  const reference = stages['act3autochess_m01'];
  if (!reference) throw new Error('act3autochess_m01 is missing from ' + stagesFile);
  // the official mode list of a map, kept to the modes this build defines (the same filter build-third-maps applies)
  const modes = (reference.modes || []).filter((m) => config.modes?.[m]);
  const warnings = [], added = [], stale = [], pools = [];
  for (const spec of NEW_MAPS) {
    if (!fs.existsSync(path.join(levels, 'level_' + spec.id + '.bin'))) {
      warnings.push('missing client level for ' + spec.id + ' (run the extraction from the client first)');
      continue;
    }
    const built = buildThirdStage({ levels, id: spec.id, name: spec.name, weight: spec.weight, modes });
    const existing = stages[spec.id];
    if (!existing) added.push(spec.id);
    else {
      for (const field of OWNED_STAGE_FIELDS) {
        if (JSON.stringify(existing[field]) !== JSON.stringify(built[field])) stale.push({ id: spec.id, field });
      }
    }
    if (check) continue;
    // devices / mapChars / special stay whatever tools/repair-third-devices.mjs wrote (empty on the first run)
    const merged = { ...built };
    for (const field of ['devices', 'devicesByKind', 'mapChars', 'mapCharsByKind', 'special']) {
      if (existing && existing[field] !== undefined) merged[field] = existing[field];
    }
    stages[spec.id] = orderStage(merged);
  }
  // numeric order in the stage table: each new map right after the map it follows (a new map may follow another new
  // map, so the insertion recurses; a map whose neighbour is absent lands after the map block)
  const placed = new Set();
  const placeAfter = (id, ordered) => {
    for (const spec of NEW_MAPS) {
      if (placed.has(spec.id) || spec.after !== id || !stages[spec.id]) continue;
      placed.add(spec.id);
      ordered[spec.id] = stages[spec.id];
      placeAfter(spec.id, ordered);
    }
  };
  const ordered = {};
  for (const [id, stage] of Object.entries(stages)) {
    if (NEW_MAPS.some((m) => m.id === id)) continue;   // placed at its neighbour
    ordered[id] = stage;
    placeAfter(id, ordered);
  }
  for (const spec of NEW_MAPS) if (stages[spec.id] && !Object.hasOwn(ordered, spec.id)) ordered[spec.id] = stages[spec.id];
  const orderChanged = JSON.stringify(Object.keys(ordered)) !== JSON.stringify(originalOrder);
  if (check) {
    for (const id of added) stale.push({ id, field: 'stage' });
  } else {
    for (const key of Object.keys(stages)) delete stages[key];
    for (const [id, stage] of Object.entries(ordered)) stages[id] = stage;
  }
  // the mode pools: every mode that draws the general set gains the two maps, in numeric order
  const configOut = structuredClone(config);
  const order = ['act3autochess_m01', 'act3autochess_m02', 'act3autochess_m03', 'act3autochess_m04', 'act3autochess_m05',
    'act3autochess_m06', 'act3autochess_m07', 'act3autochess_m08', 'act3autochess_m09', 'act3autochess_m10',
    'act3autochess_m11', 'act3autochess_m12'];
  for (const [modeId, mode] of Object.entries(configOut.modes || {})) {
    const pool = Array.isArray(mode.stages) ? mode.stages : null;
    if (!pool || !pool.includes(POOL_ANCHOR)) continue;
    const wanted = order.filter((id) => pool.includes(id) || NEW_MAPS.some((m) => m.id === id));
    if (wanted.length === pool.length) continue;
    pools.push(modeId);
    mode.stages = wanted;
  }
  return { added, stale, pools, orderChanged, warnings, stages, config: configOut, stagesFile, configFile };
}

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(path.resolve(process.argv[1]))) {
  const check = process.argv.slice(2).includes('--check');
  const beforeConfig = JSON.parse(fs.readFileSync(path.join(ROOT, NEW_MAP_VERSION_DIR, 'config.json'), 'utf8'));
  const plan = planNewMaps({ check });
  for (const w of plan.warnings) console.warn('warning: ' + w);
  const poolsChanged = !sameJson(beforeConfig.modes, plan.config.modes);
  const orderChanged = plan.orderChanged === true;
  if (check) {
    const drift = plan.stale.length + (poolsChanged ? 1 : 0) + (orderChanged ? 1 : 0);
    console.log('third-season new maps: ' + NEW_MAPS.length + ' template(s) checked, ' + drift + ' drift');
    for (const s of plan.stale) console.log('  stale: ' + s.id + ' ' + s.field);
    if (poolsChanged) console.log('  stale: mode stage pools');
    if (orderChanged) console.log('  stale: the stage table order');
    if (drift) process.exitCode = 1;
  } else if (!plan.stale.length && !poolsChanged && !plan.added.length && !orderChanged) {
    console.log('third-season new maps: already up to date');
  } else {
    const stagesOut = JSON.stringify(plan.stages, null, 2) + '\n';
    const configOut = JSON.stringify(plan.config, null, 2) + '\n';
    fs.writeFileSync(plan.stagesFile, stagesOut);
    fs.writeFileSync(plan.configFile, configOut);
    console.log('third-season new maps: added ' + plan.added.length + ', refreshed ' + (NEW_MAPS.length - plan.added.length));
    for (const id of plan.added) console.log('  + ' + id);
    for (const s of plan.stale) console.log('  ~ ' + s.id + ' ' + s.field);
    for (const modeId of plan.pools) console.log('  pool ' + modeId + ' gains ' + NEW_MAPS.map((m) => m.id).join(', '));
  }
}
