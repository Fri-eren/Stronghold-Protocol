// Restore the third-season garrison blackboards from the supplied official FlatBuffers table.
// Field 9 is a vector of blackboard tables, not the legacy charLevel scalar.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export function decodeGarrisons(bytes) {
  const end = bytes.length;
  const u32 = (p) => bytes.readUInt32LE(p);
  const target = (p) => p + u32(p);
  const field = (table, slot) => {
    if (table < 128 || table + 4 > end) return 0;
    const vt = table - bytes.readInt32LE(table);
    if (vt < 128 || vt + 4 > end) return 0;
    const size = bytes.readUInt16LE(vt);
    if (size < 4 || size > 256 || vt + size > end || 4 + slot * 2 >= size) return 0;
    const offset = bytes.readUInt16LE(vt + 4 + slot * 2);
    return offset && table + offset + 4 <= end ? table + offset : 0;
  };
  const string = (p) => {
    if (!p || p + 4 > end) return null;
    const t = target(p);
    if (t < 128 || t + 4 > end) return null;
    const n = u32(t);
    if (n > 20000 || t + 4 + n >= end || bytes[t + 4 + n] !== 0) return null;
    return bytes.toString('utf8', t + 4, t + 4 + n);
  };
  let dict = 0;
  for (let p = 128; p + 20 < end; p += 4) {
    const n = u32(p);
    if (n < 300 || n > 1000 || p + 4 + n * 4 > end) continue;
    if (string(field(target(p + 4), 0)) !== 'garrison_01_a') continue;
    if ([0, 1, 2, 3].every((i) => {
      const t = target(p + 4 + i * 4);
      return /^garrison_\d+_[ab]$/.test(string(field(t, 0)) || '') && field(t, 1);
    })) { dict = p; break; }
  }
  if (!dict) throw new Error('Official garrison dictionary not found');
  const out = {};
  for (let i = 0; i < u32(dict); i++) {
    const entry = target(dict + 4 + i * 4);
    const id = string(field(entry, 0));
    const t = target(field(entry, 1));
    const bb = {}, bbStr = {};
    const bp = field(t, 9);
    if (bp) {
      const v = target(bp), count = u32(v);
      if (count > 500 || v + 4 + count * 4 > end) throw new Error(`Invalid blackboard: ${id}`);
      for (let j = 0; j < count; j++) {
        const item = target(v + 4 + j * 4);
        const key = string(field(item, 0));
        if (!key) throw new Error(`Invalid blackboard key: ${id}`);
        let k = key, suffix = 1;
        while (Object.hasOwn(bb, k) || Object.hasOwn(bbStr, k)) k = `${key}_${suffix++}`;
        const text = string(field(item, 2));
        if (text) bbStr[k] = text;
        else {
          const p = field(item, 1);
          const value = p ? bytes.readFloatLE(p) : 0;
          if (!Number.isFinite(value)) throw new Error(`Invalid blackboard number: ${id}.${k}`);
          bb[k] = value;
        }
      }
    }
    const desc = string(field(t, 0));
    out[id] = { bb, bbStr, desc, descRaw: string(field(t, 10)) || desc,
      effectType: string(field(t, 6)), battleRuneKey: string(field(t, 8)) };
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const source = process.argv[2] || fileURLToPath(new URL('../../gamedata/client/excel/activity_table071163', import.meta.url));
  const dir = new URL('../data/versions/act3autochess-v3_1/', import.meta.url);
  const records = decodeGarrisons(fs.readFileSync(source));
  const garrisons = JSON.parse(fs.readFileSync(new URL('garrisons.json', dir), 'utf8'));
  const chess = JSON.parse(fs.readFileSync(new URL('chess.json', dir), 'utf8'));
  for (const [id, g] of Object.entries(garrisons)) {
    const r = records[id];
    if (!r) throw new Error(`Missing official garrison: ${id}`);
    Object.assign(g, r, { effectKey: r.bbStr.key || r.effectType, charLevel: 0,
      owners: Object.values(chess).filter((c) => c.garrisonIds?.includes(id)).map((c) => c.chessId).sort() });
  }
  fs.writeFileSync(new URL('garrisons.json', dir), JSON.stringify(garrisons, null, 2) + '\n');
  console.log(`Restored ${Object.keys(garrisons).length} third-season garrison blackboards`);
}
