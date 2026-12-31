// Third-season fast mode: supplied s3_funny_mode.json + native client level tables.
import fs from 'node:fs';
const dir = new URL('../data/versions/act3autochess-v3_1/', import.meta.url);
const client = new URL('../../gamedata/client/', import.meta.url);
const read = name => JSON.parse(fs.readFileSync(new URL(name + '.json', dir), 'utf8'));
const source = JSON.parse(fs.readFileSync(new URL('./versions/third-funny.json', import.meta.url), 'utf8'));
const config = read('config'), waves = read('waves'), bosses = read('bosses'), enemies = read('enemies');
class FB {
  constructor(file) { this.b = fs.readFileSync(file); this.root = this.obj(128); }
  obj(p) { return p + this.b.readUInt32LE(p); }
  field(t, n) { const v = t - this.b.readInt32LE(t); const o = 4 + 2 * n < this.b.readUInt16LE(v) ? this.b.readUInt16LE(v + 4 + 2 * n) : 0; return o ? t + o : 0; }
  int(t, n, d = 0) { const p = this.field(t, n); return p ? this.b.readInt32LE(p) : d; }
  byte(t, n) { const p = this.field(t, n); return p ? this.b.readUInt8(p) : 0; }
  float(t, n) { const p = this.field(t, n); return p ? this.b.readFloatLE(p) : 0; }
  ref(t, n) { const p = this.field(t, n); return p ? this.obj(p) : 0; }
  string(t, n) { const p = this.ref(t, n); return p ? this.b.toString('utf8', p + 4, p + 4 + this.b.readUInt32LE(p)) : ''; }
  array(t, n) { const p = this.ref(t, n); return p ? Array.from({ length: this.b.readUInt32LE(p) }, (_, i) => this.obj(p + 4 + 4 * i)) : []; }
}
const database = JSON.parse(fs.readFileSync(new URL('../.cache/enemy_database.json', import.meta.url), 'utf8')).enemies;
const hb = new FB(new URL('excel/enemy_handbook_table493349', client));
const handbook = Object.fromEntries(hb.array(hb.root, 1).map(t => [hb.string(t, 0), hb.ref(t, 1)]));
const plain = s => s.replace(/<[@$][^>]*>|<\/>/g, '');
function ensureEnemy(key) {
  if (enemies[key]) return enemies[key];
  const raw = database.find(e => e.Key === key)?.Value[0]?.enemyData, h = handbook[key];
  if (!raw || !h) throw Error('Missing native enemy ' + key);
  const val = (k, d = 0) => raw[k]?.m_defined ? raw[k].m_value : d;
  const attr = (k, d = 0) => raw.attributes[k]?.m_defined ? raw.attributes[k].m_value : d;
  const bb = rows => Object.fromEntries((rows || []).filter(x => x.valueStr == null).map(x => [x.key, x.value]));
  const bs = rows => Object.fromEntries((rows || []).filter(x => x.valueStr != null).map(x => [x.key, x.valueStr]));
  const descRaw = hb.string(h, 6);
  return enemies[key] = { key, name: hb.string(h, 4), level: 0, rank: val('levelType', 'NORMAL'), handbookIndex: hb.string(h, 1), desc: plain(descRaw), descRaw, applyWay: val('applyWay', 'NONE'),
    stats: { maxHp: attr('maxHp'), atk: attr('atk'), def: attr('def'), res: attr('magicResistance'), moveSpeed: attr('moveSpeed'), bat: attr('baseAttackTime', 1), aspd: attr('attackSpeed', 100), rangeRadius: Math.max(0, val('rangeRadius')), rawRangeRadius: val('rangeRadius'), blockCnt: attr('blockCnt', 1), massLevel: attr('massLevel'), lpr: val('lifePointReduce', 1), hpRecoveryPerSec: attr('hpRecoveryPerSec'), elementRes: attr('epResistance'), elementDmgRes: attr('epDamageResistance'), hitRatePhys: attr('damageHitratePhysical', 1), hitRateArts: attr('damageHitrateMagical', 1), dmgType: 'phys', dmgTypes: ['phys'], motion: val('motion', 'WALK'), immunities: Object.fromEntries(['stun', 'silence', 'sleep', 'frozen', 'levitate'].map(k => [k, attr(k + 'Immune', false)])), otherImmunities: ['disarmedCombat', 'feared', 'palsy', 'attract', 'teleport'].filter(k => attr(k + 'Immune', false)), tauntLevel: attr('tauntLevel') },
    abilities: hb.array(h, 13).map(t => plain(hb.string(t, 0))), talents: { bb: bb(raw.talentBlackboard), bbStr: bs(raw.talentBlackboard) }, skills: (raw.skills || []).map(s => ({ key: s.prefabKey, prefabKey: s.prefabKey, priority: s.priority, cooldown: s.cooldown, initCooldown: s.initCooldown, spCost: s.spCost, bb: bb(s.blackboard), bbStr: bs(s.blackboard) })), notCountInTotal: val('notCountInTotal', false), tags: val('enemyTags', []), isFlyEnemy: false, season3: true };
}
// The fast-mode table includes boss_11 (蛮), omitted by the earlier third-season import.
const activity = new FB(new URL('excel/activity_table071163', client));
const bossRows = Object.fromEntries(activity.array(4608796, 33).map(t => [activity.string(t, 0), activity.ref(t, 1)]));
const e = ensureEnemy('enemy_9029_acfnc'), row = bossRows.boss_11;
const hpByMode = Object.fromEntries(activity.array(row, 3).map(t => [activity.string(t, 0), activity.int(t, 1)]));
bosses.boss_11 = { bossId: 'boss_11', enemyKey: e.key, handbookId: e.key, name: e.name, sortId: 8, weight: activity.int(row, 2), hidden: false, bloodPoint: { FUNNY: hpByMode.mode_single_funny }, bloodPointByMode: hpByMode, lpr: e.stats.lpr, templates: {}, escortsByTemplate: {}, parts: [], abilities: e.abilities, season3: true };
function decodeBoss(id) {
  const f = new FB(new URL('levels/level_' + id + '.bin', client));
  const point = t => [f.int(t, 0), f.int(t, 1)];
  const route = t => {
    const steps = f.array(t, 5).map(p => { const type = f.int(p, 0), pos = point(f.ref(p, 2)); return type === 1 ? { t: 'wait', s: f.float(p, 1) } : type === 5 ? { t: 'patrol', p: pos } : type === 6 ? null : { t: 'move', p: pos }; }).filter(Boolean);
    return { motion: f.int(t, 0) === 1 ? 'FLY' : 'WALK', start: point(f.ref(t, 1)), end: point(f.ref(t, 2)), checkpoints: steps.filter(p => p.p).map(p => p.p), ...(steps.length ? { steps } : {}) };
  };
  const action = (t, time = 0) => ({ time: time + f.float(t, 4), key: f.string(t, 2), count: f.int(t, 3, 1), interval: f.float(t, 5), routeIndex: f.int(t, 6) });
  const actions = fr => f.array(fr, 1).filter(a => f.byte(a, 1) === 1).map(a => action(a));
  const spawns = []; let time = 0;
  for (const w of f.array(f.root, 14)) { time += f.float(w, 0); for (const fr of f.array(w, 3)) { time += f.float(fr, 0); spawns.push(...actions(fr).map(a => ({ ...a, time: a.time + time }))); } }
  const branches = Object.fromEntries(f.array(f.root, 15).map(t => [f.string(t, 0), f.array(f.ref(t, 1), 0).map(actions)]));
  const boss = Object.values(bosses).find(b => !b.hidden && spawns.some(s => s.key === b.enemyKey));
  if (!boss) throw Error('Missing boss record for ' + id + ': ' + spawns.map(s => s.key).join(','));
  for (const s of [...spawns, ...Object.values(branches).flat(2)]) {
    if (s.key.startsWith('enemy_')) ensureEnemy(s.key);
    if (s.key === boss.enemyKey) s.tag = 'boss';
  }
  return { id, kind: 'boss', solo: true, bossId: boss.bossId, maxPlayTime: 120, dp: { init: 10, perSec: 1, max: 99 }, characterLimit: 8, moveMultiplier: .5, bgm: f.string(f.root, 3), routes: f.array(f.root, 10).map(route), extraRoutes: f.array(f.root, 11).map(route), spawns, branches, overrides: {}, devices: [], totalCount: spawns.reduce((n, s) => n + s.count, 0), slotCounts: {}, usedBy: [], source: 'client act3autochess native level' };
}
const id = source.modeId, mode = config.modes[id];
Object.assign(mode, { name: source.name, code: source.code, sortId: source.sortId, color: '#' + source.color, iconId: source.iconId, backgroundId: source.backgroundId, desc: source.desc, unlockText: source.unlockText, coef: source.coef, reward: source.reward, tier: source.tier, specialPhaseTime: source.specialPhaseTime, activeBondIds: source.activeBondIds, inactiveBondIds: source.inactiveBondIds, inactiveEnemyKeys: source.inactiveEnemyKeys, lastRound: 9, bossRound: 9, hiddenRound: null, enemyScale: source.derivedEnemyScale, enemyScaleSource: { file: 'S3-FUNNY.md', kind: 'project-derived, not official client multipliers' } });
mode.hiddenBossWeights = {};
mode.bossWeights = {};
for (const b of Object.values(bosses)) delete b.templates[id];
for (const wave of Object.values(waves)) if (wave.usedBy) wave.usedBy = wave.usedBy.filter(u => u.modeId !== id);
for (const row of source.rounds) {
  const round = mode.rounds[String(row.round)];
  round.prepTimeData = row.prepTime;
  if (row.round !== 9) {
    const key = row.levels[0].replace(/^level_/, '').toLowerCase();
    if (!waves[key]) throw Error('Missing wave ' + key);
    round.template = key;
  } else {
    round.bossTemplates = {};
    for (const level of row.levels) {
      const key = level.replace(/^level_/, '').toLowerCase();
      const wave = decodeBoss(key), boss = bosses[wave.bossId];
      wave.usedBy = [{ modeId: id, round: 9, bossId: wave.bossId }];
      waves[key] = wave;
      boss.templates[id] = { round: 9, template: key };
      boss.escortsByTemplate[key] = wave.spawns.filter(s => s.key !== boss.enemyKey).map(s => ({ key: s.key, slot: s.slot || null, count: s.count }));
      round.bossTemplates[boss.bossId] = key;
      mode.bossWeights[boss.bossId] = boss.weight;
    }
  }
}
for (const [name, value] of Object.entries({ config, waves, bosses, enemies })) fs.writeFileSync(new URL(name + '.json', dir), JSON.stringify(value, null, 2) + '\n');
// Register the real portrait of the newly restored leader.
const manifestFile = new URL('../data/assets.json', import.meta.url);
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
if (!manifest.enemies[e.key]?.icon) {
  const response = await fetch('https://raw.githubusercontent.com/yuanyan3060/ArknightsGameResource/main/enemy/' + e.key + '.png');
  if (!response.ok) throw Error('Leader portrait: ' + response.status);
  const folder = new URL('../public/assets/enemy/icon/', import.meta.url);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(new URL(e.key + '.png', folder), Buffer.from(await response.arrayBuffer()));
  manifest.enemies[e.key] = { ...manifest.enemies[e.key], icon: '/assets/enemy/icon/' + e.key + '.png' };
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
}
console.log('Imported third-season fast mode: 9 rounds, ' + Object.keys(mode.bossWeights).length + ' native bosses, 18 active / 8 inactive bonds');
