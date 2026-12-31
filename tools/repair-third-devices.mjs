// tools/repair-third-devices.mjs — restore the third season's scene devices and band map characters.
//
// WHY: the third season's ten stages were built from the client's map cells alone (tools/build-third-maps.mjs), so their
// devices / mapChars stayed [] and special {}: no 阻隔工事, no 射击台, no 气流, no 沼泽 parameters, and the 外勤医疗
// 预备干员-医疗 / Touch never stood on their stage slot (band_amedic places them at stage.mapChars positions,
// server/sim/content/tokens.js spawnMapChar). Battle deploy maps, the bot's airflow model and the renderer all read the
// same records.
//
// WHERE: every third-season map is three client levels — level_<id>_sub_01/02/03.bin, the ordinary / 联防 / 首领 arena
// prefabs (the 36x55 level_<id>.bin is the combined editor layout; the prefabs are its three cut-outs). Each prefab's
// predefines table is root field 16, whose field 0 is characterInsts and field 1 is tokenInsts. An instance table:
//   0 position (a {row,col} table) · 1 direction (0 UP 1 RIGHT 2 DOWN 3 LEFT) · 2 hidden (bool) · 3 alias (string)
//   7 inst ({0 characterKey, 1 level, 2 phase}) · 8 skillIndex · 9 mainSkillLvl · 10/12 unknown (unused here)
// The prefabs are in their arena's own coordinates: build-third-maps places sub_01 row r at board row r+7, sub_02 at r+8
// and sub_03 unchanged (columns are board columns), so devices and map characters are translated the same way.
//
// WHAT: decode predefines -> translate to board coordinates -> reuse the same-key device record (role/stats/rangeGrid/
// skill/desc) from data/versions/act2autochess-v2_1/stages.json (the device tables are unchanged between the seasons: the
// values match the official character_table / skill_table) -> write `devicesByKind` / `mapCharsByKind` per arena
// (normal/unite/boss; the ordinary arena is also mirrored to `devices` / `mapChars`, the default variant the prep
// board, the bot and the renderer read) -> derive `special` from the device records (tile terrain keeps its own bb).
// shared/stageVariant.js stageForKind() picks the arena's list, so a 联防 battle never loads the ordinary arena's devices.
//
// [ASSUMED] / gaps:
//   * trap_196_cnnon (m10, 盐坨子炮) has no season-2 template: EXTRA_DEVICES carries its official character_table record
//     (phase 0 level 1 attributes, skill sktok_cnnon level 1) and the attack geometry of the official tables + PRTS
//     (character_table's rangeId 0-1 is only the 1x1 panel range; the skill blackboard carries no numbers): every level-1
//     instance shoots a shell 4 tiles in front of it (level 1/4 -> 4th, 2/5 -> 5th, 3/6 -> 6th tile) that damages every
//     allied unit within 1.5 for 100 % ATK physical damage, every 6 s (spData spCost 6, increment 1, initSp 0), can hit
//     air and ignores camouflage. role 'cannon' + shellOffset / splashRadius carry those two numbers to the sim
//     (server/sim/content/devices.js installCannons). NOT modelled (see the version README): the 载客/传送 (carry one
//     ground unit of weight <= 3 to the blast centre), 不死/immunities, 不可选中/嘲讽-1, the passability rewrite, and an
//     attackable enemy unit — a permanent non-wave enemy would stop the field from clearing and leak at the time limit.
//   * per-instance mainSkillLvl (field 9) is not applied: every reused device skill's blackboard is level-invariant at
//     the levels the levels author (the blower's copy already carries level 2), and the season-3 device tables are not
//     imported; only 双眼皮 is level-sensitive and no third-season prefab carries one.
//   * special is one object per stage: the three arenas of a map carry the same terrain families with the same parameters
//     (checked: m04 感染 / m06 沼泽 / m12 优化 are in all three variants; 沼泽's numbers come from its own device). A map
//     whose arenas differ would need a specialByKind.
//   * m02's 阻隔工事/射击台 are hidden in the official level (the 模拟战场演变 cards switch them on); the third season's
//     card table is not imported yet, so that arena starts without them — the data is faithful to the level file.
//
// WAVE-LEVEL DEVICES: a boss / hidden wave template may reference predefined traps by alias from its branches (昆图斯's
// 断裂生殖: SummonTentac reads tpl.devices by alias and falls back to a random target when none resolves —
// server/sim/content/bosses.js). The third-season boss import left every template's devices []. The same predefines
// decode applies with the boss level's own offset (BOSS_ROUTE_OFFSET [1,2], tools/repair-third-boss-routes.mjs): this
// tool rewrites ONLY the devices field of the third-season boss/hidden templates whose client level carries predefined
// tokens — today act3autochess_h07_04_s (4 × trap_039_dstnta). routes / extraRoutes / spawns and every other field stay
// exactly as the route import wrote them; the non-solo act3autochess_h07_04 template is not imported (boss_4's multi
// rounds still use act1autochess_h07_04, which has its devices), so a level with devices and no template only warns.
//
//   node tools/repair-third-devices.mjs [levels目录]           # write stages.json (backup in .cache/third-devices-backup)
//   node tools/repair-third-devices.mjs --check                # report only, exit 1 when the data is stale
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { GEO } from '../shared/constants.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const VERSION_DIR = 'data/versions/act3autochess-v3_1';
export const DEFAULT_LEVELS = path.join(ROOT, '../gamedata/client/levels');
/** Same-key device records (role / stats / rangeGrid / skill / desc) of the previous season. */
export const TEMPLATE_STAGES = 'data/versions/act2autochess-v2_1/stages.json';
/** Boss / hidden wave templates play the 21-column prefab: level coordinates + [1,2] (repair-third-boss-routes.mjs). */
export const WAVE_DEVICE_OFFSET = Object.freeze([1, 2]);
export const WAVES_FILE = 'waves.json';
/** The client's prefabs per arena and how their rows map onto the engine's 19x21 board (build-third-maps.mjs). */
export const KINDS = Object.freeze([
  { kind: 'normal', sub: 'sub_01', rowOffset: 7, rect: GEO.NORMAL_RECT },
  { kind: 'unite', sub: 'sub_02', rowOffset: 8, rect: GEO.UNITE_RECT },
  { kind: 'boss', sub: 'sub_03', rowOffset: 0, rect: GEO.BOSS_RECT },
]);
export const STAGE_NUMBERS = Object.freeze(['01', '02', '03', '04', '05', '06', '09', '10', '11', '12']);
/** The stage fields this tool owns; every other field is left untouched. */
export const OWNED_FIELDS = Object.freeze(['devices', 'devicesByKind', 'mapChars', 'mapCharsByKind', 'special']);
const DIRS = Object.freeze(['UP', 'RIGHT', 'DOWN', 'LEFT']);
/** Range grid [[dRow,dCol]…] facing RIGHT -> the direction (row 0 = bottom, so UP = +row); unknown keeps RIGHT. */
const ROTATE = Object.freeze({
  UP: ([r, c]) => [c, -r],
  LEFT: ([r, c]) => [-r, -c],
  DOWN: ([r, c]) => [-c, r],
});
/** The one device no previous-season stage has (see the header's [ASSUMED] note). Source: the local client's official
 *  character_table / skill_table / range_table (trap_196_cnnon, fetched 2026-11-01), the same fields build-data writes. */
const EXTRA_DEVICES = Object.freeze({
  trap_196_cnnon: {
    name: '盐坨子炮',
    stats: { maxHp: 30000, atk: 1200, def: 3000, res: 0, bat: 6, aspd: 100, blockCnt: 0 },
    rangeGrid: [[0, 0]],
    skill: {
      skillId: 'sktok_cnnon',
      name: '吃盐坨子吧！',
      level: 1,
      desc: '向前方发射炮弹造成物理溅射伤害，可以将周围1名重量小于等于3的地面敌人传送至爆炸中心',
      descRaw: '向前方发射炮弹造成物理溅射伤害，可以将周围1名重量小于等于<@ba.vup>3</>的地面敌人传送至爆炸中心',
      bb: {},
      bbStr: {},
    },
    desc: '不容易受到我方单位的攻击',
    role: 'cannon',
    // PRTS 盐坨子炮 装置机制: 「等级为1,4时，炮击落点为身前第四格；等级为2,5时身前第五格；等级为3,6时身前第六格」.
    shellOffsetByLevel: Object.freeze({ 1: 4, 2: 5, 3: 6, 4: 4, 5: 5, 6: 6 }),
    // PRTS 装置机制: 炮弹落地后对半径1.5范围内的所有我方单位造成攻击力100%的物理伤害（可对空，无视迷彩）.
    splashRadius: 1.5,
  },
});

/** Minimal FlatBuffers reader for the client's level tables (same field access as repair-third-wave-actions.mjs). */
class FB {
  constructor(file) { this.b = fs.readFileSync(file); this.root = this.obj(128); }
  obj(p) { return p + this.b.readUInt32LE(p); }
  field(t, n) { const v = t - this.b.readInt32LE(t); const o = 4 + 2 * n < this.b.readUInt16LE(v) ? this.b.readUInt16LE(v + 4 + 2 * n) : 0; return o ? t + o : 0; }
  int(t, n, d = 0) { const p = this.field(t, n); return p ? this.b.readInt32LE(p) : d; }
  byte(t, n, d = 0) { const p = this.field(t, n); return p ? this.b.readUInt8(p) : d; }
  ref(t, n) { const p = this.field(t, n); return p ? this.obj(p) : 0; }
  string(t, n) { const p = this.ref(t, n); return p ? this.b.toString('utf8', p + 4, p + 4 + this.b.readUInt32LE(p)) : ''; }
  array(t, n) { const p = this.ref(t, n); return p ? Array.from({ length: this.b.readUInt32LE(p) }, (_, i) => this.obj(p + 4 + 4 * i)) : []; }
}

/**
 * The predefined instances of one client level: devices = predefines.tokenInsts, mapChars = predefines.characterInsts,
 * in the file's order, in the level's own coordinates.
 * @param {string} file level_<id>[_sub_0N].bin
 */
export function decodePredefines(file) {
  const f = new FB(file);
  const pre = f.field(f.root, 16) ? f.obj(f.field(f.root, 16)) : 0;
  if (!pre) return { devices: [], mapChars: [] };
  const inst = (t) => {
    const sub = f.obj(f.field(t, 7));
    const pos = f.obj(f.field(t, 0));
    return {
      key: f.string(sub, 0),
      level: f.int(sub, 1, 1) || 1,
      phase: f.int(sub, 2, 0),
      alias: f.string(t, 3) || null,
      pos: [f.int(pos, 0), f.int(pos, 1)],
      dir: DIRS[f.int(t, 1, 0)] ?? 'UP',
      hidden: f.byte(t, 2) === 1,
      skillIndex: f.int(t, 8, 0),
      mainSkillLvl: f.int(t, 9, 1) || 1,
    };
  };
  return { devices: f.array(pre, 1).map(inst), mapChars: f.array(pre, 0).map(inst) };
}

/** Direction-rotated range grid (see ROTATE); dir is a DIRS value. */
export function rotateRange(grid, dir) {
  const rot = ROTATE[dir] ?? null;
  return grid.map((p) => (rot ? rot(p) : p).map((x) => x + 0));
}

/** The same-key record of every previous-season stage device (first occurrence; the season-2 device tables are stable). */
export function deviceTemplates(file = path.join(ROOT, TEMPLATE_STAGES)) {
  const stages = JSON.parse(fs.readFileSync(file, 'utf8'));
  const out = new Map();
  for (const stage of Object.values(stages)) for (const d of stage.devices || []) if (d?.key && !out.has(d.key)) out.set(d.key, d);
  return out;
}

/**
 * One stage device record (the data/stages.json shape) from its client instance: the template's role/stats/rangeGrid/
 * skill/desc plus this instance's key, alias, board position, direction, hidden and the rotated absolute rangeTiles.
 */
export function deviceRecord(inst, kind, templates) {
  const pos = [inst.pos[0] + kind.rowOffset, inst.pos[1]];
  const tpl = templates.get(inst.key) ?? EXTRA_DEVICES[inst.key] ?? null;
  const rangeGrid = tpl?.rangeGrid ? structuredClone(tpl.rangeGrid) : null;
  const rangeTiles = rangeGrid
    ? rotateRange(rangeGrid, inst.dir).map(([dr, dc]) => [pos[0] + dr, pos[1] + dc])
      .filter(([r, c]) => r >= 0 && r < GEO.ROWS && c >= 0 && c < GEO.COLS)
    : null;
  // 盐坨子炮's attack geometry: the landing offset follows the instance level (PRTS), the splash radius is constant.
  const cannon = tpl?.role === 'cannon'
    ? { shellOffset: tpl.shellOffsetByLevel?.[inst.level] ?? tpl.shellOffsetByLevel?.[1] ?? 4, splashRadius: tpl.splashRadius ?? 1.5 }
    : null;
  return {
    key: inst.key,
    name: tpl?.name ?? inst.key,
    alias: inst.alias,
    pos,
    dir: inst.dir,
    hidden: inst.hidden,
    role: tpl?.role ?? null,
    ...(cannon ?? {}),
    stats: tpl?.stats ? structuredClone(tpl.stats) : null,
    rangeGrid,
    rangeTiles,
    skill: tpl?.skill ? structuredClone(tpl.skill) : null,
    desc: tpl?.desc ?? null,
    active: !inst.hidden,
  };
}

/** One map-character record (the shape the previous seasons use: key / alias / pos / dir / hidden). */
export function mapCharRecord(inst, kind) {
  return { key: inst.key, alias: inst.alias, pos: [inst.pos[0] + kind.rowOffset, inst.pos[1]], dir: inst.dir, hidden: inst.hidden };
}

/**
 * Wave-template devices of one client boss/hidden level (the previous seasons' waves.json shape: key / alias / board
 * position / direction / hidden). The boss prefab plays 21 columns, so the level's own coordinates shift by
 * WAVE_DEVICE_OFFSET — the same offset repair-third-boss-routes.mjs applies to the routes of these levels.
 */
export function decodeWaveDevices(file) {
  return decodePredefines(file).devices.map((inst) => ({
    key: inst.key,
    alias: inst.alias,
    pos: [inst.pos[0] + WAVE_DEVICE_OFFSET[0], inst.pos[1] + WAVE_DEVICE_OFFSET[1]],
    dir: inst.dir,
    hidden: inst.hidden,
  }));
}

/** id → planned devices of every third-season boss/hidden wave template whose client level carries predefined tokens. */
export function waveDevicePlan(waves, levels) {
  const planned = new Map();
  for (const [id, wave] of Object.entries(waves)) {
    if (!id.startsWith('act3autochess_') || !wave || (wave.kind !== 'boss' && wave.kind !== 'hidden')) continue;
    const file = path.join(levels, 'level_' + id + '.bin');
    if (!fs.existsSync(file)) continue;
    const devices = decodeWaveDevices(file);
    if (devices.length) planned.set(id, devices);
  }
  return planned;
}

/** Set only the devices field of the planned wave templates (the writer and its test share this helper). */
export function applyWaveDevices(waves, planned) {
  for (const [id, devices] of planned) if (waves[id]) waves[id].devices = devices;
  return waves;
}

/**
 * The stage's special block, from the device records: mire 沼泽控制 / blower 气流 / tideController 潮汐控制. The numbers
 * are the device skill's own blackboard — the same entries build-data writes; intervalSec is the skill's charge time
 * (沼泽控制 spData.maxChargeTime 1, not carried by the stage record) [ASSUMED = research 05 value].
 *
 * Tile-derived terrain is NOT copied here (no special.infection / special.smog): shared/terrain.js's terrainBlackboard
 * merges the tile's own bb and lets special OVERRIDE it, and a third-season tile carries the official blackboard itself
 * (test/terrain-season3.test.js asserts the live tile values drive the battle).
 */
export function deriveSpecial(devicesByKind) {
  const special = {};
  const all = [...devicesByKind.normal, ...devicesByKind.unite, ...devicesByKind.boss];
  const first = (role) => all.find((d) => d.role === role) || null;
  const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const mire = first('mireController');
  if (mire) {
    const bb = mire.skill?.bb ?? {};
    special.mire = {
      source: mire.key,
      intervalSec: 1,
      aspdPerStack: num(bb.attack_speed, -0.05),
      moveMulPerStack: num(bb.move_speed, -0.05),
      maxStacks: num(bb.max_stack_cnt, 10),
      heavyWeight: num(bb.value, 3),
      clearedOnLeave: true,
    };
  }
  const blower = first('blower');
  if (blower) special.blower = { rangeGrid: structuredClone(blower.rangeGrid), bb: { ...(blower.skill?.bb ?? {}) }, desc: blower.skill?.desc ?? null };
  const tide = first('tideController');
  if (tide) special.deepsea = { source: tide.key, skillId: tide.skill?.skillId ?? null, bb: { ...(tide.skill?.bb ?? {}) } };
  return special;
}

/** Keep the stage's authored key order, inserting the new per-arena blocks next to their defaults. */
export function orderStage(stage) {
  const order = ['id', 'name', 'weight', 'active', 'modes', 'size', 'rows', 'tiles', 'rowsByKind', 'sceneByKind',
    'devices', 'devicesByKind', 'mapChars', 'mapCharsByKind', 'special', 'runes', 'globalBuffs', 'options',
    'sourceLayout', 'config', 'partial'];
  const out = {};
  for (const key of order) if (Object.hasOwn(stage, key)) out[key] = stage[key];
  for (const key of Object.keys(stage)) if (!Object.hasOwn(out, key)) out[key] = stage[key];
  return out;
}

/**
 * Plan (and, unless check, apply) the third-season devices / map characters / special for every map.
 * @param {{ levels?: string, dir?: string, templates?: string, check?: boolean }} [opts]
 * @returns {{ changes: Array<{ id: string, field: string }>, maps: Array<{ id: string, devices: any, mapChars: any }>,
 *   warnings: string[], unknownKeys: string[] }}
 */
export function planThirdDevices({ levels = DEFAULT_LEVELS, dir = path.join(ROOT, VERSION_DIR), templates = path.join(ROOT, TEMPLATE_STAGES), numbers = STAGE_NUMBERS, check = false } = {}) {
  const stagesFile = path.join(dir, 'stages.json');
  const stages = JSON.parse(fs.readFileSync(stagesFile, 'utf8'));
  const known = deviceTemplates(templates);
  const warnings = [];
  const unknownKeys = new Set();
  const changes = [];
  const maps = [];
  for (const number of numbers) {
    const id = 'act3autochess_m' + number;
    const stage = stages[id];
    if (!stage) { warnings.push('missing stage ' + id); continue; }
    const devicesByKind = {};
    const mapCharsByKind = {};
    for (const kind of KINDS) {
      const file = path.join(levels, 'level_' + id + '_' + kind.sub + '.bin');
      if (!fs.existsSync(file)) { warnings.push('missing client level ' + path.relative(ROOT, file)); devicesByKind[kind.kind] = []; mapCharsByKind[kind.kind] = []; continue; }
      const decoded = decodePredefines(file);
      for (const inst of decoded.devices) if (!known.has(inst.key) && !EXTRA_DEVICES[inst.key]) unknownKeys.add(inst.key);
      devicesByKind[kind.kind] = decoded.devices.map((inst) => deviceRecord(inst, kind, known));
      mapCharsByKind[kind.kind] = decoded.mapChars.map((inst) => mapCharRecord(inst, kind));
    }
    const planned = {
      devices: devicesByKind.normal,
      devicesByKind,
      mapChars: mapCharsByKind.normal,
      mapCharsByKind,
      special: deriveSpecial(devicesByKind),
    };
    for (const field of OWNED_FIELDS) if (!isDeepStrictEqual(stage[field], planned[field])) changes.push({ id, field });
    if (!check) {
      for (const field of OWNED_FIELDS) stage[field] = planned[field];
      stages[id] = orderStage(stage);
    }
    maps.push({ id, devices: devicesByKind, mapChars: mapCharsByKind });
  }
  // Boss / hidden wave templates: only their devices field (see the header) — routes / spawns stay as imported.
  const wavesFile = path.join(dir, WAVES_FILE);
  const waves = JSON.parse(fs.readFileSync(wavesFile, 'utf8'));
  const wavesChanges = [];
  const plannedWaves = waveDevicePlan(waves, levels);
  for (const [id, devices] of plannedWaves) if (!isDeepStrictEqual(waves[id].devices, devices)) wavesChanges.push({ id, field: 'devices' });
  // an official level with predefined devices but no template for it: its branches would fall back to a random point
  for (const name of fs.readdirSync(levels)) {
    if (!/^level_act3autochess_h0[78]_.*\.bin$/.test(name)) continue;
    const id = name.slice('level_'.length, -'.bin'.length);
    if (waves[id] || !decodePredefines(path.join(levels, name)).devices.length) continue;
    warnings.push('level ' + id + ' has predefined devices but waves.json has no template ' + id + ' (its branch aliases cannot resolve)');
  }
  const backup = path.join(ROOT, '.cache/third-devices-backup');
  const saveBackup = (source) => {
    fs.mkdirSync(backup, { recursive: true });
    const saved = path.join(backup, path.basename(source));
    if (!fs.existsSync(saved)) fs.writeFileSync(saved, JSON.stringify(JSON.parse(fs.readFileSync(source, 'utf8')), null, 2) + '\n');
  };
  if (!check && changes.length) {
    saveBackup(stagesFile);
    fs.writeFileSync(stagesFile, JSON.stringify(stages, null, 2) + '\n');
  }
  if (!check && wavesChanges.length) {
    saveBackup(wavesFile);
    fs.writeFileSync(wavesFile, JSON.stringify(applyWaveDevices(waves, plannedWaves), null, 2) + '\n');
  }
  for (const key of unknownKeys) warnings.push('device ' + key + ' has no role/stats template (key/pos/dir/hidden only)');
  return { changes, wavesChanges, plannedWaves: [...plannedWaves.keys()], maps, warnings, unknownKeys: [...unknownKeys] };
}

/** Per-arena device/map-character counts for a report line. */
export function describeMap(entry) {
  return KINDS.map(({ kind }) => {
    const devices = entry.devices[kind];
    const roles = new Map();
    for (const d of devices) { const role = d.role ?? d.key; roles.set(role, (roles.get(role) || 0) + 1); }
    const summary = [...roles].map(([role, n]) => role + ' ' + n).join(', ') || 'none';
    return kind + ': ' + devices.length + ' (' + summary + ') / mapChars ' + entry.mapChars[kind].length;
  }).join(' | ');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  // --dir <data dir> / --numbers 01,02,… target another build and its own stage list: V3_1_1 also fields m07 / m08
  // (tools/repair-third-new-maps.mjs), whose devices this same planner owns.
  const flagValue = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] ?? null : null; };
  const dirFlag = flagValue('--dir');
  const numbersFlag = flagValue('--numbers');
  const flagValues = new Set([dirFlag, numbersFlag].filter(Boolean));
  const levelsArg = args.find((a) => !a.startsWith('-') && !flagValues.has(a));
  const levels = levelsArg ? path.resolve(levelsArg) : DEFAULT_LEVELS;
  if (!fs.existsSync(levels)) throw new Error('Missing official level directory: ' + levels);
  const numbers = numbersFlag ? String(numbersFlag).split(',').map((s) => s.trim().padStart(2, '0')) : STAGE_NUMBERS;
  const out = planThirdDevices({ levels, dir: dirFlag ? path.resolve(ROOT, dirFlag) : undefined, numbers, check });
  for (const map of out.maps) console.log(map.id + '  ' + describeMap(map));
  for (const id of out.plannedWaves) console.log(id + '  wave devices: ' + out.plannedWaves.length + ' template(s)');
  for (const warning of out.warnings) console.warn('warning: ' + warning);
  const stale = out.changes.length + out.wavesChanges.length;
  if (check) {
    if (!stale) {
      console.log('Third-season stage devices, map characters, special and wave-template devices are up to date');
      process.exit(0);
    }
    for (const c of out.changes) console.log('stale: ' + c.id + ' ' + c.field);
    for (const c of out.wavesChanges) console.log('stale: ' + c.id + ' ' + c.field + ' (waves.json)');
    console.error(stale + ' fields are stale — run node tools/repair-third-devices.mjs');
    process.exit(1);
  }
  if (!stale) console.log('Nothing to repair: every third-season stage and boss wave template already matches the client levels');
  else console.log('Repaired ' + out.changes.length + ' stage fields on ' + new Set(out.changes.map((c) => c.id)).size + ' stages and '
    + out.wavesChanges.length + ' wave-template fields on ' + new Set(out.wavesChanges.map((c) => c.id)).size + ' templates');
}
