// Re-decode the third-season wave templates' SPAWN actions from the supplied official client level files.
//
// Why: the first import (2026-11-08) read the actions through a season-2 schema template and lost part of them for
// some normal/hidden rounds — act3autochess_h02 kept 7 of 17 actions, h04 2 of 21, h06 5 of 25, 07 8 of 15 — and the
// surviving records kept only `preDelay` (the engine reads `time`), with some counts and routeIndexes null. Two
// consequences in a match:
//   * every action of those rounds spawned at game second 0 (the engine reads `time`, never `preDelay`), and rounds
//     that kept a null count spawned one unit instead of three;
//   * a round whose random faction pick is a FLY type dropped EVERY action of a template that had lost its flyer
//     placeholders (NF/EF/SF) — the class filter in server/match/waves.js skips ground placeholders on a FLY round — so
//     the battle started with no enemies at all (an empty wave).
//
// The official level files hold the missing actions: root field 14 = waves (each wave's field 3 = fragments, each
// fragment's field 1 = actions), an action's field 2 = enemy key, 3 = count, 4 = preDelay, 5 = interval, 6 = routeIndex,
// and field 1's low byte = managedByScheduler (`1` for the SPAWN actions the wave schedules). Routes come from fields
// 10 / 11 through repair-third-wave-routes.mjs' decoder with the board offset every adapted third-season arena uses.
//
// The tool only rewrites templates whose stored spawns are a prefix of the re-decoded list (same key, and the same time
// where one was stored) and that carry no `tag` — a boss/escort template (h07_* / h08_*) is owned by
// import-third-bosses.mjs, which also keeps its branch spawns. Idempotent.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeLevelRoutes } from './repair-third-wave-routes.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const VERSION_DIR = path.join(ROOT, 'data/versions/act3autochess-v3_1');
const DEFAULT_LEVELS = path.join(ROOT, '../gamedata/client/levels');
/** The official normal-wave coordinates are relative to their left blue gate (0,0); every adapted arena places it at (9,2). */
export const WAVE_OFFSET = Object.freeze([9, 2]);

/** Minimal FlatBuffers reader for the client's level tables (the same field access import-third-bosses.mjs uses). */
class FB {
  constructor(file) { this.b = fs.readFileSync(file); this.root = this.obj(128); }
  obj(p) { return p + this.b.readUInt32LE(p); }
  field(t, n) { const v = t - this.b.readInt32LE(t); const o = 4 + 2 * n < this.b.readUInt16LE(v) ? this.b.readUInt16LE(v + 4 + 2 * n) : 0; return o ? t + o : 0; }
  int(t, n, d = 0) { const p = this.field(t, n); return p ? this.b.readInt32LE(p) : d; }
  byte(t, n, d = 0) { const p = this.field(t, n); return p ? this.b.readUInt8(p) : d; }
  float(t, n, d = 0) { const p = this.field(t, n); return p ? this.b.readFloatLE(p) : d; }
  ref(t, n) { const p = this.field(t, n); return p ? this.obj(p) : 0; }
  string(t, n) { const p = this.ref(t, n); return p ? this.b.toString('utf8', p + 4, p + 4 + this.b.readUInt32LE(p)) : ''; }
  array(t, n) { const p = this.ref(t, n); return p ? Array.from({ length: this.b.readUInt32LE(p) }, (_, i) => this.obj(p + 4 + 4 * i)) : []; }
}

const round6 = (v) => Math.round(Number(v) * 1e6) / 1e6;

/**
 * The official level of one template: its SPAWN schedule (game seconds, key, count, interval, route index), its routes and
 * the level options the season-2 templates also carry (maxPlayTime / dp / character limit / move multiplier).
 * @param {string} file level_<id>.bin @param {number[]} offset board offset of the route coordinates
 */
export function decodeThirdWave(file, offset = WAVE_OFFSET) {
  const f = new FB(file);
  const { routes, extraRoutes } = decodeLevelRoutes(fs.readFileSync(file), offset);
  const spawns = [];
  let waveT = 0;
  for (const w of f.array(f.root, 14)) {
    waveT += f.float(w, 0);
    let fragT = waveT;
    let fragEnd = fragT;
    for (const fr of f.array(w, 3)) {
      fragT += f.float(fr, 0);
      for (const a of f.array(fr, 1)) {
        if (f.byte(a, 1) !== 1) continue; // an action the week's script runs, not a scheduler SPAWN
        const key = f.string(a, 2);
        if (!key.startsWith('enemy_')) continue;
        const count = Math.max(1, f.int(a, 3, 1));
        const interval = f.float(a, 5);
        const time = round6(fragT + f.float(a, 4));
        spawns.push({ time, key, count, interval, routeIndex: Math.max(0, f.int(a, 6)) });
        fragEnd = Math.max(fragEnd, time + interval * (count - 1));
      }
    }
    waveT = Math.max(waveT, fragEnd) + f.float(w, 1);
  }
  const opt = f.ref(f.root, 0);
  return {
    routes,
    extraRoutes,
    spawns,
    options: {
      characterLimit: f.int(opt, 0),
      initialCost: f.int(opt, 2),
      maxCost: f.int(opt, 3),
      costIncreaseTime: f.float(opt, 4, 1),
      moveMultiplier: f.float(opt, 5, 0.5),
      maxPlayTime: f.float(opt, 12),
    },
  };
}

/**
 * Rewrite the third-season wave templates from the official level files.
 * @param {{ levels?: string, dir?: string, write?: boolean }} [opts]
 * @returns {{ repaired: string[], skipped: Array<{ id: string, reason: string }> }}
 */
export function repairThirdWaveActions({ levels = DEFAULT_LEVELS, dir = VERSION_DIR, write = true } = {}) {
  const wavesFile = path.join(dir, 'waves.json');
  const waves = JSON.parse(fs.readFileSync(wavesFile, 'utf8'));
  const factions = JSON.parse(fs.readFileSync(path.join(dir, 'factions.json'), 'utf8'));
  /** placeholder key → its template slot (N / E / S / NF / EF / SF / T / TF) */
  const slotOf = Object.fromEntries(Object.entries(factions.templateSlots || {}).map(([slot, key]) => [key, slot]));
  const repaired = [];
  const skipped = [];
  for (const [id, wave] of Object.entries(waves)) {
    if (!id.startsWith('act3autochess_')) continue;
    const level = path.join(levels, `level_${id}.bin`);
    if (!fs.existsSync(level)) continue;
    // Boss / hidden-core escort templates (h07_*, h08_*) carry tag: boss / part spawns built with their branch data by
    // import-third-bosses.mjs; this decoder only knows the level's own scheduler actions.
    if (Array.isArray(wave.spawns) && wave.spawns.some((s) => s && s.tag)) continue;
    if (/_h0[78]_/.test(id)) continue;
    const stored = Array.isArray(wave.spawns) ? wave.spawns : [];
    const decoded = decodeThirdWave(level);
    if (!decoded.spawns.length) { skipped.push({ id, reason: 'the level file has no scheduler spawn action' }); continue; }
    // Only a template whose stored list is a prefix of the official one is a lost decode; anything else is a different
    // level and stays untouched.
    let prefix = true;
    for (let i = 0; i < stored.length; i++) {
      const s = stored[i];
      const a = decoded.spawns[i];
      if (!a || (s.key ?? s.enemyKey) !== a.key) { prefix = false; break; }
      const t = s.time ?? s.preDelay;
      if (typeof t === 'number' && Number.isFinite(t) && Math.abs(t - a.time) > 1e-6) { prefix = false; break; }
    }
    if (!prefix) { skipped.push({ id, reason: 'the stored spawns are not a prefix of the official level' }); continue; }
    if (decoded.spawns.some((s) => s.routeIndex >= decoded.routes.length)) {
      skipped.push({ id, reason: `action route index outside the ${decoded.routes.length} native routes` });
      continue;
    }
    const spawns = decoded.spawns.map((s) => ({
      time: s.time,
      key: s.key,
      count: s.count,
      interval: s.interval,
      routeIndex: s.routeIndex,
      ...(slotOf[s.key] ? { slot: slotOf[s.key] } : {}),
    }));
    const slotCounts = {};
    for (const s of spawns) if (s.slot) slotCounts[s.slot] = (slotCounts[s.slot] || 0) + s.count;
    Object.assign(wave, {
      routes: decoded.routes,
      extraRoutes: decoded.extraRoutes,
      spawns,
      totalCount: spawns.reduce((n, s) => n + s.count, 0),
      slotCounts,
      maxPlayTime: decoded.options.maxPlayTime > 0 ? decoded.options.maxPlayTime : wave.maxPlayTime ?? null,
      dp: { init: decoded.options.initialCost, perSec: decoded.options.costIncreaseTime || 1, max: decoded.options.maxCost },
      characterLimit: decoded.options.characterLimit || wave.characterLimit || null,
      moveMultiplier: decoded.options.moveMultiplier,
      partial: false,
      routeSource: `official client level_${id}.bin`,
      routeOffset: [...WAVE_OFFSET],
      actionSource: `official client level_${id}.bin`,
    });
    repaired.push(id);
  }
  if (write) fs.writeFileSync(wavesFile, JSON.stringify(waves, null, 2) + '\n');
  return { repaired, skipped };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const levels = process.argv[2] && !process.argv[2].startsWith('-') ? path.resolve(process.argv[2]) : DEFAULT_LEVELS;
  const check = process.argv.includes('--check');
  if (!fs.existsSync(levels)) throw new Error(`Missing official level directory: ${levels}`);
  const out = repairThirdWaveActions({ levels, write: !check });
  console.log(`${check ? 'Checked' : 'Repaired'} ${out.repaired.length} third-season wave templates from ${levels}`);
  for (const id of out.repaired) console.log(`  ${id}`);
  for (const s of out.skipped) console.log(`  skipped ${s.id}: ${s.reason}`);
}
