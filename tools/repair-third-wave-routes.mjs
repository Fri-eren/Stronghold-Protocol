// Restore third-season normal/escape/training routes from the supplied official level files.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function decodeLevelRoutes(bytes, offset = [0, 0]) {
  const ref = (p) => p + bytes.readUInt32LE(p);
  const field = (t, n) => {
    const v = t - bytes.readInt32LE(t), k = 4 + n * 2;
    if (k >= bytes.readUInt16LE(v)) return 0;
    const o = bytes.readUInt16LE(v + k);
    return o ? t + o : 0;
  };
  const int = (t, n) => field(t, n) ? bytes.readInt32LE(field(t, n)) : 0;
  const float = (t, n) => field(t, n) ? bytes.readFloatLE(field(t, n)) : 0;
  const object = (t, n) => field(t, n) ? ref(field(t, n)) : 0;
  const array = (t, n) => {
    const v = object(t, n);
    if (!v) return [];
    const count = bytes.readUInt32LE(v);
    if (count > 10000 || v + 4 + count * 4 > bytes.length) throw new Error('Invalid route vector');
    return Array.from({ length: count }, (_, i) => ref(v + 4 + i * 4));
  };
  const point = (t) => {
    if (!t) throw new Error('Missing route position');
    return [int(t, 0) + offset[0], int(t, 1) + offset[1]];
  };
  const types = { 0: 'move', 1: 'wait', 5: 'patrol' };
  const route = (t) => {
    const steps = array(t, 5).map((cp) => {
      const type = int(cp, 0), name = types[type];
      // The native branch trigger is handled by the wave script, not a movement leg.
      if (type === 6) return null;
      if (!name) throw new Error(`Unknown checkpoint type: ${type}`);
      if (name === 'wait') return { t: name, s: float(cp, 1) };
      return { t: name, p: point(object(cp, 2)) };
    }).filter(Boolean);
    return { motion: int(t, 0) === 1 ? 'FLY' : 'WALK', start: point(object(t, 1)), end: point(object(t, 2)),
      checkpoints: steps.filter((s) => s.p).map((s) => s.p), ...(steps.length ? { steps } : {}) };
  };
  const root = ref(128);
  return { routes: array(root, 10).map(route), extraRoutes: array(root, 11).map(route) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const levels = process.argv[2] || fileURLToPath(new URL('../../gamedata/client/levels/', import.meta.url));
  const dir = new URL('../data/versions/act3autochess-v3_1/', import.meta.url);
  const waves = JSON.parse(fs.readFileSync(new URL('waves.json', dir), 'utf8'));
  const stages = JSON.parse(fs.readFileSync(new URL('stages.json', dir), 'utf8'));
  // The official normal-wave coordinates are relative to their left blue gate (0,0).
  // Every adapted third-season normal/unite arena places that gate at (9,2).
  for (const stage of Object.values(stages)) {
    const row = [...stage.rows[9]], tile = stage.tiles[row[2]];
    if (tile?.tileKey !== 'tile_end') throw new Error(`Normal-wave origin changed: ${stage.id}`);
  }
  let count = 0;
  for (const [id, wave] of Object.entries(waves)) {
    if (!id.startsWith('act3autochess_') || wave.kind !== 'normal') continue;
    const file = path.join(levels, `level_${id}.bin`);
    if (!fs.existsSync(file)) throw new Error(`Missing official level: ${id}`);
    const decoded = decodeLevelRoutes(fs.readFileSync(file), [9, 2]);
    // The 联防 map prefab itself has no spawn routes; its escaped_* templates do.
    if (!decoded.routes.length) {
      if (wave.spawns?.length) throw new Error(`Missing native spawn routes: ${id}`);
      continue;
    }
    for (const spawn of wave.spawns || []) {
      if (!decoded.routes[spawn.routeIndex ?? 0]) throw new Error(`Invalid route index: ${id}`);
    }
    Object.assign(wave, decoded, { routeSource: `official client level_${id}.bin`, routeOffset: [9, 2] });
    count++;
  }
  fs.writeFileSync(new URL('waves.json', dir), JSON.stringify(waves, null, 2) + '\n');
  console.log(`Restored routes for ${count} third-season wave templates`);
}
