// tools/repair-third-boss-visuals.mjs — the third season's leaders: their hit box, the attack clip the sim stands for,
// how the 淤困之茧 web is drawn, and the summon lists the client's spawn validation reads.
//
// The third season's boss records in data/versions/act3autochess-v3_1/enemies.json came from the client's enemy_database
// through tools/import-third-bosses.mjs, which only wrote the combat fields. Upstream 0.4.0 (the reference release shipped
// in ../Stronghold-Protocol, CHANGELOG 0.4.0 §37.218: 「规程的假想敌·茧、假想敌·械改为 5×3 受击区，后兽改为 3×3」) carries the
// values the game tables do not. This tool applies them:
//
//   · hitArea — 巨型单位 的受击矩形 (server/sim/body.js; the client's picking reads the same field): 茧 / 茧·隐秘 / 械 take
//     the 5×3 box the mode's other giants use ({ w: 4.95, h: 2.95, dx: 0, dy: 1 }); 鳍 and 矩兽 are NOT giant and carry
//     none; the 淤困之茧 web is a point unit. (The 3×3 box belongs to 后兽 enemy_2123_dyjsww, which this version's data
//     does not carry.)
//   · attackAnim { clip, dur, hit } — the attack clip an unblocked enemy stands for (server/sim/ai.js attackStand), read
//     from the asset manifest (data/assets.json), never from a client file.
//   · spine — the model id (matches the enemy key; written explicitly as the earlier seasons do).
//   · summons — the enemy keys a record may spawn (server/match/fields.js: a client result may add those beyond the
//     schedule): 茧 summons the 淤困之茧, 械 its two 量变之械 forms. Without them a client-authoritative battle rejected the
//     web the kit spawns.
// The 淤困之茧 keeps a small modelScale: its own spine exists only in the client, the manifest draws it with the leader's
// skeleton (spineAliasOf) and the client tints it toward silk (ALIAS_TINT in public/js/render/units.js). [ASSUMED look]
//
//   node tools/repair-third-boss-visuals.mjs            write the fields
//   node tools/repair-third-boss-visuals.mjs --check    compare only, exit 1 when stale
//
// Idempotent; a record that already carries a hand-authored value of the right shape keeps it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENEMIES = path.join(ROOT, 'data/versions/act3autochess-v3_1/enemies.json');
const ASSETS = path.join(ROOT, 'data/assets.json');
const canonical = (value) => JSON.stringify(value, null, 2) + '\n';

/** The official 巨型单位 hit box the mode's giants share (5×3). */
export const GIANT_HIT_AREA = Object.freeze({ w: 4.95, h: 2.95, dx: 0, dy: 1 });
/** The 淤困之茧 web, drawn with the leader's skeleton: small enough to read as a cocoon on the bound operator. */
export const COCOON_KEY = 'enemy_9036_acweb';
export const COCOON_MODEL_SCALE = 0.25;
/**
 * Per-record plan of upstream 0.4.0 (the reference release): `hitArea` null = not a giant (the field must not be there),
 * `summons` the enemy keys the record may spawn. Anything not listed here is left untouched.
 */
export const BOSS_FIELDS = Object.freeze({
  enemy_9035_acspider: { hitArea: GIANT_HIT_AREA, summons: ['enemy_9036_acweb'] },
  enemy_9035_acspider_2: { hitArea: GIANT_HIT_AREA, summons: ['enemy_9036_acweb'] },
  enemy_9037_aceel: { hitArea: null, summons: [] },
  enemy_9037_aceel_2: { hitArea: null, summons: [] },
  enemy_2124_dyjsfg: { hitArea: null, summons: [] },
  // 械's model exists only in the local client (assets.json carries spineLocal, no clips), so its attack clip is the
  // one upstream 0.4.0 records instead of a manifest lookup.
  enemy_9029_acfnc: { hitArea: GIANT_HIT_AREA, summons: ['enemy_9028_acfncb', 'enemy_9027_acfnca'], attackAnim: { clip: 'A_Attack', dur: 3.333, hit: 0.733 } },
});

/**
 * The attack clip an enemy record should carry, from the asset manifest: the clip the client plays (anims.attack.loop,
 * not an Idle stand-in) and its first OnAttack frame. Null when the manifest has no attacking clip.
 * @param {object} manifest data/assets.json
 * @param {object} record the enemy record (its `spine` names the model)
 */
export function attackAnimOf(manifest, record) {
  const spineId = record.spine || record.key;
  const sp = manifest?.enemies?.[spineId]?.spine;
  const a = sp?.anims?.attack;
  if (!a || typeof a.loop !== 'string' || a.via === 'idle') return null;
  const dur = sp.animations?.[a.loop];
  if (!(dur > 0)) return null;
  const hit = Array.isArray(sp.hits?.[a.loop]) && sp.hits[a.loop].length ? sp.hits[a.loop][0] : null;
  return { clip: a.loop, dur, ...(Number.isFinite(hit) ? { hit } : {}) };
}

/**
 * The record changes this tool makes for one enemy: { set: {field: value}, remove: [field] } (empty when nothing applies).
 * @param {object} record the enemy record (a `key` is added by the caller)
 * @param {object} manifest data/assets.json
 */
export function plannedFields(record, manifest) {
  const set = {};
  const remove = [];
  const plan = BOSS_FIELDS[record.key];
  if (plan) {
    if (plan.hitArea) set.hitArea = { ...plan.hitArea };
    else if (record.hitArea !== undefined) remove.push('hitArea');
    set.summons = [...plan.summons];
    set.spine = record.spine || record.key;
    const anim = plan.attackAnim || attackAnimOf(manifest, { ...record, spine: record.spine || record.key });
    if (anim) set.attackAnim = anim;
  }
  if (record.key === COCOON_KEY) {
    set.spine = record.spine || record.key;
    if (!Number.isFinite(record.modelScale)) set.modelScale = COCOON_MODEL_SCALE;
  }
  return { set, remove };
}

/** Plan the file: { enemies, changes } (changes lists "key.field" and "key.-field"). */
export function plan(enemies, manifest) {
  const next = structuredClone(enemies);
  const changes = [];
  for (const [key, record] of Object.entries(next)) {
    if (!record) continue;
    const { set, remove } = plannedFields({ ...record, key }, manifest);
    for (const [field, value] of Object.entries(set)) {
      if (JSON.stringify(record[field]) === JSON.stringify(value)) continue;
      record[field] = value;
      changes.push(key + '.' + field);
    }
    for (const field of remove) {
      if (record[field] === undefined) continue;
      delete record[field];
      changes.push(key + '.-' + field);
    }
  }
  return { enemies: next, changes };
}

async function main() {
  const check = process.argv.slice(2).includes('--check');
  const enemies = JSON.parse(fs.readFileSync(ENEMIES, 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(ASSETS, 'utf8'));
  const { enemies: want, changes } = plan(enemies, manifest);
  if (!changes.length) { console.log('third-season boss visuals: already up to date'); return; }
  if (check) { console.error('third-season boss visuals are stale (' + changes.length + ' field(s)): ' + changes.slice(0, 8).join(', ') + (changes.length > 8 ? ' …' : '')); process.exitCode = 1; return; }
  fs.writeFileSync(ENEMIES, canonical(want));
  console.log('third-season boss visuals: wrote ' + changes.length + ' field(s): ' + changes.slice(0, 16).join(', ') + (changes.length > 16 ? ' …' : ''));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) await main();
