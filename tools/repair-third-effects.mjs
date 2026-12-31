// Decode the official season-three FlatBuffers effect blackboards, without guessing values from descriptions.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export function decodeThirdEffects(bytes) {
  const end = bytes.length;
  const u32 = p => bytes.readUInt32LE(p);
  const target = p => p + u32(p);
  const field = (t, slot) => {
    if (t < 128 || t + 4 > end) return 0;
    const v = t - bytes.readInt32LE(t);
    if (v < 128 || v + 4 > end) return 0;
    const size = bytes.readUInt16LE(v);
    if (size < 4 || size > 256 || v + size > end || 4 + slot * 2 >= size) return 0;
    const offset = bytes.readUInt16LE(v + 4 + slot * 2);
    return offset && t + offset + 4 <= end ? t + offset : 0;
  };
  const string = p => {
    if (!p || p + 4 > end) return null;
    const t = target(p);
    if (t < 128 || t + 4 > end) return null;
    const n = u32(t);
    return n < 20000 && t + 4 + n < end && bytes[t + 4 + n] === 0
      ? bytes.toString('utf8', t + 4, t + 4 + n) : null;
  };
  const vector = v => {
    if (v < 128 || v + 4 > end || u32(v) > 5000 || v + 4 + u32(v) * 4 > end) return null;
    return Array.from({ length: u32(v) }, (_, i) => target(v + 4 + i * 4));
  };
  const dictionary = (first, count, validate) => {
    for (let p = 128; p + 4 < end; p += 4) {
      if (u32(p) !== count) continue;
      const es = vector(p);
      if (!es || string(field(es[0], 0)) !== first) continue;
      const value = field(es[0], 1);
      if (value && validate(target(value))) return es;
    }
    throw new Error(`Official dictionary not found: ${first}`);
  };
  const descriptions = {};
  for (const e of dictionary('aceffect_band_7', 465, t => string(field(t, 0)) === 'aceffect_band_7' && !!string(field(t, 5)))) {
    const id = string(field(e, 0)), t = target(field(e, 1));
    descriptions[id] = { name: string(field(t, 4)), descRaw: string(field(t, 5)) || '' };
  }
  const descriptionParams = {};
  for (const e of dictionary('bondeffect_yan_2', 33, t => !!field(t, 0) && !!vector(target(field(t, 0))))) {
    const id = string(field(e, 0)), t = target(field(e, 1)), p = field(t, 0);
    descriptionParams[id] = (p ? vector(target(p)) : []).map((row, index) => {
      const max = field(row, 2), min = field(row, 3);
      return { index, base: string(field(row, 0)), perStack: string(field(row, 1)),
        ...(max ? { max: bytes.readFloatLE(max) } : {}), ...(min ? { min: bytes.readFloatLE(min) } : {}) };
    });
  }
  // effectBuffInfoDataDict is the dictionary whose values are vectors of rune tables.
  let entries;
  for (let p = 128; p + 4 < end; p += 4) {
    if (u32(p) < 400 || u32(p) > 1000) continue;
    const es = vector(p);
    if (!es || string(field(es[0], 0)) !== 'aceffect_band_8') continue;
    const value = field(es[0], 1);
    const buffs = value && vector(target(value));
    if (!buffs?.length || typeof string(field(buffs[0], 0)) !== 'string') continue;
    entries = es;
    break;
  }
  if (!entries) throw new Error('Official season-three effect blackboards not found');
  const out = {};
  for (const e of entries) {
    const id = string(field(e, 0));
    const buffs = vector(target(field(e, 1)));
    if (!id || !buffs) throw new Error('Invalid effect dictionary entry');
    out[id] = buffs.map(t => {
      const key = string(field(t, 0)), bb = {}, bbStr = {};
      const p = field(t, 1);
      const items = p ? vector(target(p)) : [];
      if (!key || !items) throw new Error(`Invalid effect buff: ${id}`);
      for (const item of items) {
        const k = string(field(item, 0)), text = string(field(item, 2));
        if (!k) throw new Error(`Invalid effect parameter: ${id}`);
        if (text !== null && text !== '') bbStr[k] = text;
        else {
          const n = field(item, 1), value = n ? bytes.readFloatLE(n) : 0;
          if (!Number.isFinite(value)) throw new Error(`Invalid effect number: ${id}.${k}`);
          bb[k] = value;
        }
      }
      return { key, bb, bbStr };
    });
  }
  let bonds;
  for (let p = 128; p + 4 < end; p += 4) {
    if (u32(p) !== 26) continue;
    const es = vector(p);
    if (!es || string(field(es[0], 0)) !== 'yanShip') continue;
    const t = target(field(es[0], 1));
    if (string(field(t, 1)) !== '炎') continue;
    bonds = {};
    for (const e of es) {
      const id = string(field(e, 0)), row = target(field(e, 1));
      const scalar = i => field(row, i) ? u32(field(row, i)) : 0;
      const thresholdTemplate = string(field(row, 6));
      const ap = field(row, 7);
      const values = ap ? vector(target(ap)).map(t => Number(bytes.toString('utf8', t + 4, t + 4 + u32(t)))) : [];
      const descRaw = string(field(row, 2));
      bonds[id] = { activeCount: scalar(4), thresholdTemplate,
        ...(descRaw ? { descRaw, desc: descRaw.replace(/<[@$][^>]*>|<\/>/g, '') } : {}),
        countMode: scalar(5) === 1 ? 'BOARD_AND_DECK' : scalar(5) === 3 ? 'BOARD_ALL_CHESS' : 'BOARD',
        countsHand: scalar(5) === 1, countsGoldenOnly: thresholdTemplate === 'count_threshold_upward_golden',
        maxCount: thresholdTemplate === 'count_threshold_downward' ? values[1] - 1 : null };
    }
    break;
  }
  if (!bonds) throw new Error('Official bond counting rules not found');
  return { effects: out, bonds, descriptions, descriptionParams };
}

export function repairThirdEffects(source) {
  const dir = new URL('../data/versions/act3autochess-v3_1/', import.meta.url);
  const read = name => JSON.parse(fs.readFileSync(new URL(name + '.json', dir), 'utf8'));
  const bonds = read('bonds'), effects = read('effects'), tokens = read('tokens'), choices = read('choices'), items = read('items');
  const tokenSource = JSON.parse(fs.readFileSync(new URL('./versions/third-bond-tokens.json', import.meta.url), 'utf8'));
  Object.assign(tokens, tokenSource.tokens);
  choices.pools.pool_equip_kjeragbond2 = { kind: 'equip', items: Object.values(items).filter(i => i.effectId === 'eff_acarm062' && !i.isGolden).map(i => i.id) };
  // Keep the existing [ASSUMED] hammer pool's effect families, resolving their season-local item ids by effect identity.
  const oldItems = JSON.parse(fs.readFileSync(new URL('../data/versions/act2autochess-v2_1/items.json', import.meta.url), 'utf8'));
  const oldChoices = JSON.parse(fs.readFileSync(new URL('../data/versions/act2autochess-v2_1/choices.json', import.meta.url), 'utf8'));
  choices.pools.pool_equip_vict.items = oldChoices.pools.pool_equip_vict.items.map(id => {
    const old = oldItems[id];
    const current = old && Object.values(items).find(i => i.effectId === old.effectId && !i.isGolden);
    if (!current) throw new Error(`Missing third-season hammer equivalent: ${id}`);
    return current.id;
  });
  const decoded = decodeThirdEffects(fs.readFileSync(source));
  // noStack is not in the decoded bond dictionary: 第二期's build copies it from the source record (build-data noStack).
  // The threshold template says which bonds count copies rather than stacking, and this season's own record carries the
  // same id and text — so the flag is carried over by id. [ASSUMED] the client's bondInfoDict field was not decoded.
  const defaultBonds = JSON.parse(fs.readFileSync(new URL('../data/bonds.json', import.meta.url), 'utf8'));
  for (const [id, b] of Object.entries(bonds)) if (defaultBonds[id]?.noStack === true) b.noStack = true;
  for (const b of Object.values(bonds)) {
    const id = b.effectKey || b.effectId;
    const buffs = decoded.effects[id];
    if (!buffs?.length) throw new Error(`No official buffs for ${b.bondId}: ${id}`);
    const bb = {}, bbStr = {};
    for (const buff of buffs) {
      for (const [k, v] of Object.entries(buff.bb)) if (!(k in bb)) bb[k] = v;
      for (const [k, v] of Object.entries(buff.bbStr)) if (!(k in bbStr)) bbStr[k] = v;
    }
    const thresholds = new Set(b.thresholds);
    for (const buff of buffs) for (const k of ['power_bond_char_cnt', 'ex_bond_char_cnt', 'power_char_cnt', 'ex_char_cnt']) {
      if (buff.bb[k] > 0) thresholds.add(buff.bb[k]);
    }
    for (const buff of buffs) if (buff.key === 'bond_activated_add_layer' && buff.bb.count > 0) thresholds.add(buff.bb.count);
    Object.assign(b, decoded.bonds[b.bondId]);
    if (b.maxCount != null) for (const n of thresholds) if (n > b.maxCount) thresholds.delete(n);
    Object.assign(b, { effectId: id, buffs, bb, bbStr, thresholds: [...thresholds].sort((a, z) => a - z) });
    const description = decoded.descriptions[id];
    if (!description?.descRaw) throw new Error(`Missing official effect description: ${id}`);
    const effectDescRaw = description.descRaw.replace(/\\+n/g, '\n');
    const effectDesc = effectDescRaw.replace(/<[@$][^>]*>|<\/>/g, '');
    const mappings = decoded.descriptionParams[id] || [];
    const effectDescParams = [...effectDescRaw.matchAll(/\{(\d+)(?::([^{}]+))?\}/g)].map(m => {
      const index = Number(m[1]), mapping = mappings[index];
      if (!mapping) throw new Error(`Missing description parameter: ${id}[${index}]`);
      for (const key of [mapping.base, mapping.perStack].filter(Boolean)) {
        if (!Number.isFinite(bb[key])) throw new Error(`Missing description blackboard: ${id}.${key}`);
      }
      return { ...mapping, format: m[2] || '0' };
    });
    Object.assign(b, { effectName: description.name, effectDesc, effectDescRaw, effectDescParams,
      baseParams: mappings.map(p => p.base), perStackParams: mappings.map(p => p.perStack) });
    const eff = effects[id] || { effectId: id, desc: b.desc, descRaw: b.descRaw };
    Object.assign(eff, { name: description.name, desc: effectDesc, descRaw: effectDescRaw, buffs, params: { ...bb, ...bbStr }, partial: false });
    effects[id] = eff;
  }
  // Bond EFFECT VARIANTS (`bondeffect_*_2`, 「-第二方向」): a strategy's auto_chess_effect_replace swaps the bond to one of
  // these, but the bond record references only its own effectId, so the variants were never rebuilt and stayed empty even
  // though the official table carries their blackboards (维多利亚-第二方向 share_equip_duration_base/per_stack;
  // 阿戈尔-第二方向 switch_cnt_max / damage_value). Rebuilt from the same decode, numbers never guessed from the text.
  let variants = 0;
  for (const [id, effect] of Object.entries(effects)) {
    if (!id.startsWith('bondeffect_')) continue;
    if ((effect.buffs || []).length) continue;
    const buffs = decoded.effects[id];
    if (!buffs || !buffs.length) continue;
    const params = {};
    for (const buff of buffs) for (const [k, v] of Object.entries({ ...buff.bb, ...buff.bbStr })) if (!(k in params)) params[k] = v;
    Object.assign(effect, { buffs, params, partial: false });
    const description = decoded.descriptions[id];
    if (description?.name) effect.name = description.name;
    if (description?.descRaw) {
      const raw = description.descRaw.replace(/\\+n/g, '\n');
      effect.descRaw = raw;
      effect.desc = raw.replace(/<[@$][^>]*>|<\/>/g, '');
    }
    const mappings = decoded.descriptionParams[id] || [];
    effect.effectDescParams = [...(effect.descRaw || '').matchAll(/\{(\d+)(?::([^{}]+))?\}/g)].map(m => ({
      ...(mappings[Number(m[1])] || {}), format: m[2] || '0',
    }));
    variants++;
  }
  if (variants) console.log('Rebuilt ' + variants + ' third-season bond effect variants from the official blackboards');
  for (const [name, records] of [['bonds', bonds], ['effects', effects], ['tokens', tokens], ['choices', choices]]) {
    fs.writeFileSync(new URL(name + '.json', dir), JSON.stringify(records, null, ['tokens', 'choices'].includes(name) ? 0 : 2) + '\n');
  }
  console.log(`Restored official blackboards for ${Object.keys(bonds).length} third-season bonds`);
}

// Equipment has its own regeneration entry so a repair never rewrites unrelated
// bond, token or choice work in progress.
export function repairThirdItems(source) {
  const dir = new URL('../data/versions/act3autochess-v3_1/', import.meta.url);
  const read = name => JSON.parse(fs.readFileSync(new URL(name + '.json', dir), 'utf8'));
  const items = read('items'), effects = read('effects');
  const decoded = decodeThirdEffects(fs.readFileSync(source));
  for (const item of Object.values(items)) {
    const buffs = decoded.effects[item.effectId];
    if (!buffs?.length) {
      if (item.partial) throw new Error(`Missing official equipment effect: ${item.id}`);
      continue; // Some composite legacy effects are supplied by their component items.
    }
    item.buffs = buffs;
    item.params = {};
    for (const b of buffs) for (const [k, v] of Object.entries({ ...b.bb, ...b.bbStr })) {
      if (!(k in item.params)) item.params[k] = v;
    }
    if (buffs.some(b => /^(equip_destory_|equip_use_main_bond|use_equip_spe_goods_equip)/.test(b.key))) item.kind = 'consume_on_equip';
    delete item.partial;
    effects[item.effectId] = { ...effects[item.effectId], buffs, params: item.params, partial: false };
  }
  for (const [name, records] of [['items', items], ['effects', effects]]) {
    fs.writeFileSync(new URL(name + '.json', dir), JSON.stringify(records, null, 2) + '\n');
  }
  console.log(`Restored official blackboards for ${Object.keys(items).length} third-season equipment records`);
}


/** Every string under the value that names a bond this season does not have, with its path. */
function missingBondRefs(value, pools, seasonBonds) {
  const out = [];
  const walk = (v, path) => {
    if (Array.isArray(v)) { v.forEach((x, i) => walk(x, path + '[' + i + ']')); return; }
    if (v && typeof v === 'object') { for (const [k, x] of Object.entries(v)) walk(x, path + '.' + k); return; }
    if (typeof v !== 'string' || !v) return;
    if (/Ship$/.test(v) && !v.includes(',')) { if (!seasonBonds.has(v)) out.push(path + ' = ' + v); return; }
    const pool = pools[v];
    if (pool && typeof pool.bond === 'string' && !seasonBonds.has(pool.bond)) out.push(path + ' = ' + v + ' (bond ' + pool.bond + ')');
  };
  walk(value, '');
  return out;
}

/**
 * The third season's 机变 cards and 策略 effects that still carry a phase-two bond reference: the first import copied
 * those records from 第二期, where 拉特兰 (lateranoShip) existed — 第三期 has 26 bonds and no 拉特兰, so the card
 * allybuff_select_7_6 (「乌萨斯驰援」) asked for a 拉特兰 piece (0 members: nothing granted) and aceffect_band_32 kept
 * 潘格尼尼's 55-coin pool_char_later payload instead of 重点监护's prep_finish_char_bond_add_layer. The official
 * blackboard is the authority (decoded from the same FlatBuffers table), so every such record is rebuilt from it, never
 * edited from its description; a pool whose bond no season record has is dropped once nothing references it.
 */
export function repairThirdEffectBondRefs(source) {
  const dir = new URL('../data/versions/act3autochess-v3_1/', import.meta.url);
  const read = (name) => JSON.parse(fs.readFileSync(new URL(name + '.json', dir), 'utf8'));
  const bonds = read('bonds'), effects = read('effects'), choices = read('choices');
  const decoded = decodeThirdEffects(fs.readFileSync(source));
  const seasonBonds = new Set(Object.keys(bonds));
  const pools = choices.pools || {};
  const repaired = [];
  for (const [id, effect] of Object.entries(effects)) {
    const refs = missingBondRefs({ buffs: effect.buffs, params: effect.params }, pools, seasonBonds);
    if (!refs.length) continue;
    const buffs = decoded.effects[id];
    if (!buffs || !buffs.length) throw new Error('No official blackboard to replace the stale bond of ' + id + ': ' + refs[0]);
    const params = {};
    for (const buff of buffs) for (const [k, v] of Object.entries({ ...buff.bb, ...buff.bbStr })) if (!(k in params)) params[k] = v;
    Object.assign(effect, { buffs, params, partial: false });
    repaired.push(id + ': ' + refs[0] + ' -> ' + buffs.map((b) => b.key).join('+'));
  }
  const referenced = new Set();
  const collect = (v) => {
    if (Array.isArray(v)) { v.forEach(collect); return; }
    if (v && typeof v === 'object') { Object.values(v).forEach(collect); return; }
    if (typeof v === 'string') referenced.add(v);
  };
  for (const effect of Object.values(effects)) collect(effect);
  const dropped = [];
  for (const [id, pool] of Object.entries(pools)) {
    if (!pool || typeof pool.bond !== 'string' || seasonBonds.has(pool.bond)) continue;
    if (referenced.has(id)) continue; // still used: the owning record's blackboard replaces it first
    delete pools[id];
    dropped.push(id + ' (bond ' + pool.bond + ')');
  }
  if (!repaired.length && !dropped.length) {
    console.log('Third-season effects: no stale bond reference');
    return;
  }
  fs.writeFileSync(new URL('effects.json', dir), JSON.stringify(effects, null, 2) + '\n');
  fs.writeFileSync(new URL('choices.json', dir), JSON.stringify(choices, null, 0) + '\n');
  for (const line of repaired) console.log('Repaired band/card effect from the official blackboard: ' + line);
  for (const line of dropped) console.log('Dropped a pool no season record can draw: ' + line);
}


/**
 * A mode may only name bonds this season has: the 独立模拟 levels are cloned from the second season's mode templates,
 * which carried 拉特兰 (lateranoShip). 第三期 has 26 bonds and no 拉特兰, so a stale id names a bond no record has
 * (reference-gaps recorded those 25 as "gaps" instead of the residue they are).
 *
 * The clone also left two lists wrong against the official 79.2.0 modeDataDict (the lists the data-generated wiki
 * tables render), so they are restored here:
 *   * 标准模拟 (mode_multi_funny) is the FUNNY 档 of 联合模拟 and carries the same 18 available / 8 unavailable split
 *     as 极速模拟 (mode_single_funny, imported from the user's S3-FUNNY.md) — the clone kept 第二期's 13/10, with
 *     奥术 switched off; 奥术 is available in 标准模拟.
 *   * 险境 / 绝境 / 终极 (mode_multi_normal/hard/abyss) make every bond of the season available; the clone carried 第二
 *     期's 22, missing 乌萨斯 / 伊比利亚 / 莱塔尼亚 / 聚合.
 * 独立模拟's 规程等级 1–20 lists stay as imported (their per-level official lists are not decoded; no rule reads them).
 *
 * It also writes the season's match-opening bond-ban data the way `Stronghold-Protocol/` (0.4.0, docs §37.104/§37.128)
 * does: `config.version.rules.bondDraw = 'regulation'` switches GameData to the 规程 draw, and `config.bans` carries the
 * per-difficulty counts —
 *   * core: 标准模拟 0 of 8 (a FUNNY match greys no core bond); 险境 / 绝境 / 终极 5 of 10; 单人 ignores the count and
 *     splits the eligible cores into two groups (floor(n/2), an odd leftover stays active) for the player to choose.
 *   * add-on: 极速模拟 / 规程等级 1–4 draw 2 (of the 10 the static list leaves), everything else 5 (of 16)
 *     [ASSUMED: the two recorded ends of the range; the middle levels follow them].
 * @returns {number} how many bond ids were dropped or lists restored
 */
export function repairThirdModeBondLists() {
  const dir = new URL('../data/versions/act3autochess-v3_1/', import.meta.url);
  const read = (name) => JSON.parse(fs.readFileSync(new URL(name + '.json', dir), 'utf8'));
  const config = read('config'), bonds = read('bonds');
  const seasonBonds = new Set(Object.keys(bonds));
  let dropped = 0;
  for (const mode of Object.values(config.modes || {})) {
    for (const key of ['activeBondIds', 'inactiveBondIds']) {
      if (!Array.isArray(mode[key])) continue;
      const kept = mode[key].filter((id) => seasonBonds.has(id));
      dropped += mode[key].length - kept.length;
      mode[key] = kept;
    }
  }
  let restored = 0;
  const modes = config.modes || {};
  const fun = modes.mode_single_funny;
  const allBonds = Object.keys(bonds).sort((a, b) => (bonds[a].bondOrder ?? 999) - (bonds[b].bondOrder ?? 999) || (a < b ? -1 : 1));
  const restore = (mode, active, inactive) => {
    if (!mode) return false;
    if (JSON.stringify([mode.activeBondIds, mode.inactiveBondIds]) === JSON.stringify([active, inactive])) return false;
    Object.assign(mode, { activeBondIds: [...active], inactiveBondIds: [...inactive] });
    return true;
  };
  // 极速模拟（已按 S3-FUNNY.md 导入）是 FUNNY 档的官方名单：标准模拟、规程等级 1–4 与它同名单；
  // 规程等级 5–20、险境 / 绝境 / 终极 26 个盟约全开（0.4.0 上游 modeDataDict 的逐模式名单）。
  const funActive = Array.isArray(fun?.activeBondIds) ? fun.activeBondIds : [...allBonds];
  const funInactive = Array.isArray(fun?.inactiveBondIds) ? fun.inactiveBondIds : [];
  if (restore(modes.mode_multi_funny, funActive, funInactive)) restored++;
  for (let n = 1; n <= 20; n++) {
    const low = n <= 4;
    if (restore(modes[`mode_single_${n}`], low ? funActive : allBonds, low ? funInactive : [])) restored++;
  }
  for (const id of ['mode_multi_normal', 'mode_multi_hard', 'mode_multi_abyss']) {
    if (restore(modes[id], allBonds, [])) restored++;
  }
  const rules = { ...(config.version && config.version.rules ? config.version.rules : {}), bondDraw: 'regulation' };
  const bans = {};
  for (let n = 1; n <= 20; n++) bans[String(n)] = n <= 4 ? { core: 0, addon: 2 } : { core: 5, addon: 5 };
  bans.FUNNY = { core: 0, addon: 2 };
  bans.NORMAL = { core: 5, addon: 5 };
  bans.HARD = { core: 5, addon: 5 };
  bans.ABYSS = { core: 5, addon: 5 };
  bans.TRAINING = { core: 0, addon: 0 };
  bans.rule = '规程：单人把可用核心盟约随机分成两组（各 floor(核心数/2)，奇数余数保持激活），选一组、另一组禁用；同盟按难度禁掉核心（标准 0/8，险境/绝境/终极 5/10）；干员在"任一核心被禁或全部附加被禁"时离开卡池；附加数量取自录像（终极 / 规程等级20 5/16，规程等级1 / 极速 2/10），其余难度同理 [ASSUMED]';
  // config.version stays the last key (test/data-versions.test.js); the old custom block is gone.
  const next = {};
  for (const [key, value] of Object.entries(config)) {
    if (key === 'bondBans') continue;
    if (key === 'bans') { next.bans = bans; continue; }
    if (key === 'version') { next.version = { ...value, rules }; continue; }
    next[key] = value;
  }
  if (!Object.hasOwn(next, 'bans')) next.bans = bans;
  if (!Object.hasOwn(next, 'version')) next.version = { ...config.version, rules };
  const changed = JSON.stringify(config) !== JSON.stringify(next);
  if (!dropped && !restored && !changed) {
    console.log('Third-season modes: no stale bond id');
    return 0;
  }
  fs.writeFileSync(new URL('config.json', dir), JSON.stringify(next, null, 2) + '\n');
  if (dropped) console.log(`Dropped ${dropped} bond id(s) this season does not have from the mode lists`);
  if (restored) console.log(`Restored ${restored} official mode bond list(s) from the 79.2.0 modeDataDict`);
  if (changed) console.log('Wrote the 规程 bond draw: version.rules.bondDraw=regulation, bans (标准 0+2, 险境+ 5+5, 规程1–4 0+2 [ASSUMED])');
  return dropped + restored + (changed ? 1 : 0);
}

/**
 * The third season's 策略 (bands.json): the first import kept 第二期's buff payloads on 第三期's renumbered effect ids,
 * so a strategy ran another strategy's mechanic — 华法琳's 重点监护 carried 休露丝's 雪域礼赠, 桑葚's 药枚实验 carried the
 * phase-two 25 % shield, and 11 strategies advertised a mechanic with an empty payload (no handler can run without one).
 * The official blackboard is the authority (decodeThirdEffects), so every band's effect record and the flattened payload
 * its handlers read (META §2: data.bands[id].buffs / .params) are rebuilt from it; an effectId the official table does
 * not cover is reported instead of guessed at.
 * @returns {string[]} band ids whose effectId has no official blackboard
 */
export function repairThirdBandEffects(source) {
  const dir = new URL('../data/versions/act3autochess-v3_1/', import.meta.url);
  const read = (name) => JSON.parse(fs.readFileSync(new URL(name + '.json', dir), 'utf8'));
  const bands = read('bands'), effects = read('effects');
  const decoded = decodeThirdEffects(fs.readFileSync(source));
  const uncovered = [];
  const cleared = [];
  let repaired = 0;
  for (const band of Object.values(bands)) {
    const id = band.effectId;
    const description = decoded.descriptions[id];
    const buffs = decoded.effects[id];
    if (!buffs || !buffs.length) {
      // An official record with a description but no buff blackboard is a 指令 strategy (拖拽使用 / 点击使用): its mechanic
      // lives in the command, so any passive payload the phase-two copy left on it is residue and is dropped.
      if (!description) { uncovered.push(band.bandId + ' ' + id); continue; }
      band.buffs = [];
      band.params = {};
      const empty = effects[id] || { effectId: id, effectType: 'BAND_INITIAL' };
      empty.buffs = [];
      empty.params = {};
      if (description.name) { empty.name = description.name; band.effectName = description.name; }
      if (description.descRaw) {
        const raw = description.descRaw.replace(/\\+n/g, '\n');
        empty.descRaw = raw;
        empty.desc = raw.replace(/<[@$][^>]*>|<\/>/g, '');
        band.effectDesc = empty.desc;
        band.effectDescRaw = empty.descRaw;
      }
      effects[id] = empty;
      cleared.push(band.bandId + ' ' + id);
      continue;
    }
    const bb = {}, bbStr = {};
    for (const buff of buffs) for (const [k, v] of Object.entries(buff.bb)) if (!(k in bb)) bb[k] = v;
    for (const buff of buffs) for (const [k, v] of Object.entries(buff.bbStr)) if (!(k in bbStr)) bbStr[k] = v;
    const params = { ...bb, ...bbStr };
    const effect = effects[id] || { effectId: id, effectType: 'BAND_INITIAL' };
    Object.assign(effect, { buffs, params, partial: false });
    if (description) {
      if (description.name) effect.name = description.name;
      if (description.descRaw) {
        const effectDescRaw = description.descRaw.replace(/\\+n/g, '\n');
        effect.descRaw = effectDescRaw;
        effect.desc = effectDescRaw.replace(/<[@$][^>]*>|<\/>/g, '');
      }
      if (description.name) band.effectName = description.name;
      if (effect.desc) { band.effectDesc = effect.desc; band.effectDescRaw = effect.descRaw; }
    }
    effects[id] = effect;
    band.buffs = buffs;
    band.params = params;
    repaired++;
  }
  fs.writeFileSync(new URL('bands.json', dir), JSON.stringify(bands, null, 2) + '\n');
  fs.writeFileSync(new URL('effects.json', dir), JSON.stringify(effects, null, 2) + '\n');
  console.log('Rebuilt the official payload of ' + repaired + ' third-season strategies');
  if (cleared.length) console.log('Cleared the phase-two passive of ' + cleared.length + ' command strategy(ies): ' + cleared.join(', '));
  if (uncovered.length) console.log('No official blackboard for: ' + uncovered.join(', '));
  return uncovered;
}


/**
 * The 级 records of a multi-level strategy (重点监护-2/3级, 药枚实验-2级, 最佳品味-1/2级, 溃心领域-2/3/4级 …): the band
 * record references the first level only, and the later ones are chosen by the handler from these siblings. The first
 * import left phase-two payloads on them (重点监护-3级 carried 崇高牺牲's blackboard, 最佳品味 carried equipment drops),
 * so every `…-N级` official record is rebuilt from the same decoded table the strategy itself uses.
 * @returns {number} how many level records were rebuilt
 */
export function repairThirdBandLevelRecords(source) {
  const dir = new URL('../data/versions/act3autochess-v3_1/', import.meta.url);
  const read = (name) => JSON.parse(fs.readFileSync(new URL(name + '.json', dir), 'utf8'));
  const effects = read('effects');
  const decoded = decodeThirdEffects(fs.readFileSync(source));
  let rebuilt = 0;
  for (const [id, effect] of Object.entries(effects)) {
    if (!/^aceffect_band_/.test(id)) continue;
    const description = decoded.descriptions[id];
    if (!description || !/-\d+级/.test(description.descRaw || '')) continue;
    const buffs = decoded.effects[id] || [];
    effect.buffs = buffs;
    effect.params = {};
    for (const buff of buffs) for (const [k, v] of Object.entries({ ...buff.bb, ...buff.bbStr })) if (!(k in effect.params)) effect.params[k] = v;
    if (description.name) effect.name = description.name;
    if (description.descRaw) {
      const raw = description.descRaw.replace(/\\+n/g, '\n');
      effect.descRaw = raw;
      effect.desc = raw.replace(/<[@$][^>]*>|<\/>/g, '');
    }
    rebuilt++;
  }
  fs.writeFileSync(new URL('effects.json', dir), JSON.stringify(effects, null, 2) + '\n');
  console.log('Rebuilt ' + rebuilt + ' third-season strategy level records from the official blackboards');
  return rebuilt;
}


/**
 * 「…的盟誓」机变卡（choices.cards.tactic 的 allybuff_select_2_*）的载荷与官方黑板不符。上一轮重建策略载荷时只覆盖了
 * bands.json 引用的 effectId；这批机变卡的 effectId 没有被任何策略引用，于是留下了错位/二期的载荷：
 *   歌蕾蒂娅的盟誓 官方 {egirShip,visiShip} ×15，数据是 {raidShip,steadShip,egirShip} ×8；
 *   佩佩的盟誓     官方 {sargonShip,skillfulShip} ×15，数据是 {lateranoShip,arcaneShip} ×10（三期没有拉特兰盟约）。
 * 官方记录同 key（global_special_choice_bond_addlayer），按 decodeThirdEffects 的 bb/bbStr 逐条重建 buffs 与 params。
 * @param {string} source activity_table 的 FlatBuffers 文件
 * @returns {number} 重建的记录条数
 */
export function repairThirdOathCards(source) {
  const dir = new URL('../data/versions/act3autochess-v3_1/', import.meta.url);
  const effectsFile = new URL('effects.json', dir);
  const effects = JSON.parse(fs.readFileSync(effectsFile, 'utf8'));
  const decoded = decodeThirdEffects(fs.readFileSync(source));
  let rebuilt = 0, cleared = 0;
  const changes = [];
  for (const [id, effect] of Object.entries(effects)) {
    if (!/^allybuff_select_2_\d+$/.test(id)) continue;
    const buffs = decoded.effects[id];
    if (!Array.isArray(buffs) || !buffs.length) continue;
    const next = buffs.map((b) => ({ ...b, countType: b.countType || 'NONE' }));
    const bb = {}, bbStr = {};
    for (const buff of buffs) for (const [k, v] of Object.entries(buff.bb || {})) if (!(k in bb)) bb[k] = v;
    for (const buff of buffs) for (const [k, v] of Object.entries(buff.bbStr || {})) if (!(k in bbStr)) bbStr[k] = v;
    const params = { ...bb, ...bbStr };
    if (JSON.stringify([effect.buffs, effect.params]) === JSON.stringify([next, params])) continue;
    const residue = JSON.stringify(effect.buffs || []).match(/lateranoShip/);
    Object.assign(effect, { buffs: next, params });
    rebuilt++;
    if (residue) cleared++;
    changes.push(id + ' → ' + JSON.stringify(bbStr));
  }
  if (rebuilt) {
    fs.writeFileSync(effectsFile, JSON.stringify(effects, null, 2) + '\n');
    console.log('Rebuilt ' + rebuilt + ' oath-card payload(s) from the official blackboards' + (cleared ? ' (' + cleared + ' carried the 拉特兰 residue)' : ''));
    for (const line of changes) console.log('  ' + line);
  }
  return rebuilt;
}

/**
 * 第三期 choices 棋盘池的官方成员（与 tools/build-data.mjs 的 `pool_chess_glady` / `pool_char_pinus` 同一份 charId
 * 列表，构建时再换成该版本的 chessId）。第三期是冻结构建，choices.json 在棋子重新编号之前就导出了，池子里写的仍是
 * **第二期**的棋子 id：歌蕾蒂娅的特质「<进入休整期时>获得1个幽灵鲨、安哲拉、深巡或斯卡蒂」实际会送出
 * 旅骨 / 复奏 / 野鬃（复奏还是【莱塔尼亚】干员，`effectsMeta` 的 grantChess → acquireChess 不拒绝显式赠送，
 * 所以本局禁用莱塔尼亚时她仍可能被送进手里）；野鬃的池子会送出地灵 / 矩 / 淬羽赫默。
 *
 * 这里按 charId 还原为该赛季的可见普通棋子；本期没有的干员（灰毫 char_431_ashlok）丢弃。目标由 charId 定义、
 * 不依赖池子当前写的 id，所以**可重复运行**（按现有 id 再解析一次会把已经正确的映射二次错位）。
 * @returns {number} 改动过的池子数
 */
export function repairThirdChoicePools() {
  return repairChoicePoolsFor('act3autochess-v3_1') + repairChoicePoolsFor('act3autochess-v3_1_1');
}

function repairChoicePoolsFor(version) {
  const dir = new URL(`../data/versions/${version}/`, import.meta.url);
  const read = (name) => JSON.parse(fs.readFileSync(new URL(name + '.json', dir), 'utf8'));
  const choices = read('choices'), chess = read('chess');
  const byChar = new Map();
  for (const [id, c] of Object.entries(chess)) {
    if (!c || c.isGolden || c.isDiy || !c.visible || c.isHidden || !c.charId) continue;
    if (!byChar.has(c.charId)) byChar.set(c.charId, id);
  }
  /** tools/build-data.mjs 的同名池定义（charId，权重） */
  const DEFINITIONS = {
    pool_chess_glady: { shape: 'items', members: ['char_263_skadi', 'char_143_ghost', 'char_4137_udflow'] },
    pool_char_pinus: { shape: 'weighted', members: [['char_496_wildmn', 10], ['char_431_ashlok', 10], ['char_430_fartth', 3]] },
  };
  const dropped = [];
  let changed = 0;
  for (const [poolId, def] of Object.entries(DEFINITIONS)) {
    const pool = choices.pools?.[poolId];
    if (!pool || pool.kind !== 'chess') continue;
    const next = [];
    for (const member of def.members) {
      const [charId, weight] = Array.isArray(member) ? member : [member, null];
      const id = byChar.get(charId);
      if (!id) { dropped.push(poolId + ':' + charId); continue; }
      next.push(def.shape === 'weighted' ? [id, weight] : id);
    }
    const before = def.shape === 'weighted' ? pool.weighted : pool.items;
    if (JSON.stringify(before) === JSON.stringify(next)) continue;
    if (def.shape === 'weighted') pool.weighted = next; else pool.items = next;
    changed++;
  }
  // 凯瑟琳's descriptions give the relative rarity, but the client does not provide the server weights.
  // [ASSUMED] 10% for each rare outcome category, with equal weight among the five special hammers.
  const items = Object.values(read('items')).filter(item => !item.isGolden && item.itemType === 'EQUIP');
  const equip = (effect) => {
    const item = items.find(item => item.effectId === 'eff_acarm' + effect);
    if (!item) throw new Error(`${version}: equipment effect ${effect} is missing`);
    return item.id;
  };
  const special = ['042', '043', '044', '045', '140'].map(equip);
  const equipPools = {
    pool_equip_kathe_0: [[equip('041'), 90], ...special.map(id => [id, 2])],
    pool_equip_rockr: [...special.map(id => [id, 18]), [equip('155'), 10]],
    // 异客's trait lists these three rewards. [ASSUMED] The common rewards are equally likely and the rare one is 10%.
    pool_equip_pasngr: [[equip('066'), 45], [equip('050'), 45], [equip('069'), 10]],
  };
  for (const [poolId, weighted] of Object.entries(equipPools)) {
    const pool = { kind: 'equip', weighted, assumed: true };
    if (JSON.stringify(choices.pools[poolId]) === JSON.stringify(pool)) continue;
    choices.pools[poolId] = pool;
    changed++;
  }
  if (!changed) {
    console.log('Third-season choice pools: up to date');
    return 0;
  }
  fs.writeFileSync(new URL('choices.json', dir), JSON.stringify(choices, null, 0) + '\n');
  console.log(`Updated ${changed} third-season choice pool(s)` + (dropped.length ? ` (dropped: ${dropped.join(', ')})` : ''));
  return changed;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const source = process.argv[2] || fileURLToPath(new URL('../../gamedata/client/excel/activity_table071163', import.meta.url));
  repairThirdEffects(source);
  repairThirdEffectBondRefs(source);
  repairThirdBandEffects(source);
  repairThirdBandLevelRecords(source);
  repairThirdOathCards(source);
  repairThirdModeBondLists();
  repairThirdChoicePools();
}
