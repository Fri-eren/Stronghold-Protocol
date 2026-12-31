// Authoritative client handbook/level FlatBuffers + enemy_database blackboards.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {fileURLToPath} from 'node:url';
import {parseSkel} from './assets/skel.mjs';
import {resolveRoles} from './assets/anim-roles.mjs';
import {normalizeAtlas} from './assets/atlas.mjs';
// The route shape (typed checkpoints, board coordinates) is owned by the repair tool: a re-import must not undo it.
import {BOSS_ROUTE_OFFSET, repairBossTemplate} from './repair-third-boss-routes.mjs';
// The wave-template device shape (key / alias / board position / direction / hidden) of a client boss level.
import {decodeWaveDevices} from './repair-third-devices.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const client=path.resolve(process.argv[2]||path.join(root,'../gamedata/client'));
const dir=path.join(root,'data/versions/act3autochess-v3_1');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const save=(p,d)=>fs.writeFileSync(p,JSON.stringify(d,null,2)+'\n');
const plain=s=>s.replace(/<[@$][^>]*>|<\/>/g,'');
class FB {
  constructor(file){this.b=fs.readFileSync(file);this.root=this.obj(128);}
  obj(p){return p+this.b.readUInt32LE(p);}
  field(t,n){const v=t-this.b.readInt32LE(t);const o=4+2*n<this.b.readUInt16LE(v)?this.b.readUInt16LE(v+4+2*n):0;return o?t+o:0;}
  int(t,n,d=0){const p=this.field(t,n);return p?this.b.readInt32LE(p):d;}
  byte(t,n,d=0){const p=this.field(t,n);return p?this.b.readUInt8(p):d;}
  float(t,n,d=0){const p=this.field(t,n);return p?this.b.readFloatLE(p):d;}
  ref(t,n){const p=this.field(t,n);return p?this.obj(p):0;}
  string(t,n){const p=this.ref(t,n);return p?this.b.toString('utf8',p+4,p+4+this.b.readUInt32LE(p)):'';}
  array(t,n){const p=this.ref(t,n);return p?Array.from({length:this.b.readUInt32LE(p)},(_,i)=>this.obj(p+4+4*i)):[];}
  dict(t,n){return Object.fromEntries(this.array(t,n).map(e=>[this.string(e,0),this.ref(e,1)]));}
}

// ===== the third season's own boss templates and round wiring (mode --templates) =============================
// The pair level level_act3autochess_h07_04.bin had no template of its own: boss_4's multi rounds still played the
// first season's act1autochess_h07_04, so this level's 4 predefined tentacle traps (trap_039_dstnta — the aliases
// 断裂生殖's SummonTentac resolves through the template's devices and branch phases) never reached the engine, and the
// device repair could only warn about it. `--templates` builds the third season's pair template from its client level
// (the same decode as its solo twin) and points boss_4's rounds at this season's templates. It also derives every
// boss / hidden template's usedBy from config.json: the old push-based import added the entries again on every run
// (h08_05 carried 12 entries for 3 references, its solo twin 64 for 16).
//
//   node tools/import-third-bosses.mjs --templates [levels dir]           # write waves / config / bosses
//   node tools/import-third-bosses.mjs --templates --check               # compare only (exit 1 on drift)
const TEMPLATE_SPECS = Object.freeze([
  {bossId: 'boss_4', id: 'act3autochess_h07_04', soloId: 'act3autochess_h07_04_s', levelSuffix: 'h07_04'},
]);

/** One usedBy record's identity: the (mode, round, boss) reference it stands for. */
const usedByKey = (entry) => entry.modeId + ':' + entry.round + ':' + (entry.bossId || '');

/** The level's own wave tables: the spawn schedule (root field 14), the branch phases (root field 15) and the bgm (3). */
function decodeLevelWaveTables(file) {
  const f = new FB(file);
  // Native action table field 0 is the action type (0 SPAWN, 6 ACTIVATE_PREDEFINED — 昆图斯's 断裂生殖 branch
  // activates the level's predefined trap devices that way). A branch's non-SPAWN records keep the type as `action`
  // (the earlier seasons' data spell it the same way, and server/sim/content/bosses.js branchSpawn skips them); a wave
  // schedule keeps only SPAWN actions. Filtering on the boolean next to the type turned trap activations into spawns
  // and left them without a type, so shared/plugins/validate.js read the device aliases as missing enemies.
  const ACTION_TYPES = new Map([[0, null], [6, 'ACTIVATE_PREDEFINED']]);
  const actionType = (t) => (ACTION_TYPES.has(f.int(t, 0)) ? ACTION_TYPES.get(f.int(t, 0)) : `UNKNOWN_${f.int(t, 0)}`);
  const action = (t, time = 0) => {
    const type = actionType(t);
    return { time: time + f.float(t, 4), key: f.string(t, 2), count: f.int(t, 3, 1), interval: f.float(t, 5), routeIndex: f.int(t, 6), ...(type ? { action: type } : {}) };
  };
  const fragments = (tables) => {
    let time = 0;
    const out = [];
    for (const w of tables) {
      time += f.float(w, 0);
      for (const fr of f.array(w, 3)) {
        time += f.float(fr, 0);
        out.push(...f.array(fr, 1).filter((a) => f.byte(a, 1) === 1 && !actionType(a)).map((a) => action(a, time)));
      }
    }
    return out;
  };
  const branches = Object.fromEntries(f.array(f.root, 15).map((t) => [f.string(t, 0),
    f.array(f.ref(t, 1), 0).map((fr) => f.array(fr, 1).filter((a) => f.byte(a, 1) === 1).map((a) => action(a)))]));
  return {bgm: f.string(f.root, 3), spawns: fragments(f.array(f.root, 14)), branches};
}

/** A template without its derived usedBy (the field is recomputed from config, so it is not part of a record). */
const withoutUsedBy = (record) => {
  const out = {...record};
  delete out.usedBy;
  return out;
};

/** Insert a key where its twin holds it (waves.json keeps one order; the new template sits before its solo twin). */
function insertBefore(object, beforeKey, key, value) {
  const entries = Object.entries(object);
  for (const k of Object.keys(object)) delete object[k];
  let placed = false;
  for (const [k, v] of entries) {
    if (k === beforeKey) { object[key] = value; placed = true; }
    object[k] = v;
  }
  if (!placed) object[key] = value;
}

/**
 * One third-season boss wave template from its client level: the solo twin's shape and meta (the level's own options
 * were never imported), the shared route decoder (board +[1,2], typed checkpoints, patrol legs), the level's spawn
 * schedule and branch phases, its predefined trap devices by alias, and its usedBy left empty (derived from config).
 */
export function bossTemplateFromLevel(spec, sibling, bossKey, levels, overrides = {}) {
  // overrides.id / overrides.solo let a caller build the other variant of the same level family (tools/repair-third-
  // missing-boss-waves.mjs builds the templates season 3 never imported, e.g. the co-op h07_01 and the h08_01 pair).
  const id = overrides.id || spec.id;
  const solo = overrides.solo === true;
  const file = path.join(levels, 'level_' + id + '.bin');
  if (!fs.existsSync(file)) throw new Error('Missing official level ' + file);
  const tables = decodeLevelWaveTables(file);
  for (const s of tables.spawns) if (s.key === bossKey) s.tag = 'boss';
  if (!tables.spawns.some((s) => s.tag === 'boss')) throw new Error('Leader missing from native wave ' + id);
  const routes = repairBossTemplate(id, fs.readFileSync(file));
  const out = {};
  for (const key of Object.keys(sibling)) {
    switch (key) {
      case 'id': out.id = id; break;
      case 'solo': out.solo = solo; break;
      case 'bossId': out.bossId = spec.bossId; break;
      case 'bgm': out.bgm = tables.bgm; break;
      case 'routes': out.routes = routes.routes; break;
      case 'extraRoutes': out.extraRoutes = routes.extraRoutes; break;
      case 'spawns': out.spawns = tables.spawns; break;
      case 'branches': out.branches = tables.branches; break;
      case 'devices': out.devices = decodeWaveDevices(file); break;
      case 'totalCount': out.totalCount = tables.spawns.reduce((n, s) => n + s.count, 0); break;
      case 'usedBy': out.usedBy = []; break;
      case 'routeSource': out.routeSource = 'official client level_' + id + '.bin'; break;
      case 'routeOffset': out.routeOffset = [...BOSS_ROUTE_OFFSET]; break;
      default: out[key] = structuredClone(sibling[key]);
    }
  }
  return out;
}

/** Every template the config references: id -> [{modeId, round, bossId?}] in mode order, rounds ascending. */
function templateRefs(config) {
  const refs = new Map();
  const push = (id, entry) => {
    if (typeof id !== 'string') return;
    if (!refs.has(id)) refs.set(id, []);
    refs.get(id).push(entry);
  };
  for (const [modeId, mode] of Object.entries(config.modes)) {
    for (const round of Object.keys(mode.rounds || {}).map(Number).sort((a, b) => a - b)) {
      const cfg = mode.rounds[String(round)];
      if (!cfg) continue;
      if (typeof cfg.template === 'string') push(cfg.template, {modeId, round});
      for (const [bossId, id] of Object.entries(cfg.bossTemplates || {})) push(id, {modeId, round, bossId});
    }
  }
  return refs;
}

/** Set every boss / hidden template's usedBy from the config's references (idempotent metadata). */
export function deriveUsedBy(waves, config) {
  const refs = templateRefs(config);
  for (const [id, wave] of Object.entries(waves)) {
    if (wave.kind !== 'boss' && wave.kind !== 'hidden') continue;
    wave.usedBy = (refs.get(id) || []).map((entry) => (entry.bossId
      ? {modeId: entry.modeId, round: entry.round, bossId: entry.bossId}
      : {modeId: entry.modeId, round: entry.round}));
  }
  return refs;
}

/** The usedBy invariant: no duplicate (mode, round, boss) reference, exactly the config's list. */
export function usedByErrors(waves, config) {
  const refs = templateRefs(config);
  const errors = [];
  for (const [id, wave] of Object.entries(waves)) {
    if (wave.kind !== 'boss' && wave.kind !== 'hidden') continue;
    const keys = (wave.usedBy || []).map(usedByKey);
    const want = (refs.get(id) || []).map(usedByKey);
    if (new Set(keys).size !== keys.length) errors.push(id + ': duplicate usedBy entries');
    if (JSON.stringify(keys) !== JSON.stringify(want)) errors.push(id + ': usedBy is not the config reference list');
  }
  return errors;
}

/**
 * Plan (and unless check apply) the third-season pair templates and boss_4's round wiring.
 * @returns {{changes: string[], errors: string[], hashes: Record<string, string>}}
 */
export function planBossTemplates({versionDir = dir, levels = path.join(client, 'levels'), check = false} = {}) {
  const files = {
    waves: path.join(versionDir, 'waves.json'),
    config: path.join(versionDir, 'config.json'),
    bosses: path.join(versionDir, 'bosses.json'),
  };
  const loaded = {};
  for (const [name, file] of Object.entries(files)) {
    const text = fs.readFileSync(file, 'utf8');
    const value = JSON.parse(text);
    if (JSON.stringify(value, null, 2) + String.fromCharCode(10) !== text) throw new Error(file + ' is not in the canonical 2-space JSON format; refusing to rewrite it');
    loaded[name] = {text, value};
  }
  const waves = loaded.waves.value, config = loaded.config.value, bosses = loaded.bosses.value;
  const changes = [];
  for (const spec of TEMPLATE_SPECS) {
    const sibling = waves[spec.soloId];
    if (!sibling) throw new Error('Missing solo template ' + spec.soloId);
    const boss = bosses[spec.bossId];
    if (!boss) throw new Error('Missing boss record ' + spec.bossId);
    const built = bossTemplateFromLevel(spec, sibling, boss.enemyKey, levels);
    if (!waves[spec.id]) { insertBefore(waves, spec.soloId, spec.id, built); changes.push('waves ' + spec.id + ': added'); }
    else if (!isDeepStrictEqual(withoutUsedBy(waves[spec.id]), withoutUsedBy(built))) { waves[spec.id] = built; changes.push('waves ' + spec.id + ': refreshed'); }
    // the solo twin carries the same trap activations: refresh its branch table from its own level too, so both
    // templates spell the non-SPAWN actions the same way (the solo template came from the earlier decode)
    const soloFile = path.join(levels, 'level_' + spec.soloId + '.bin');
    if (fs.existsSync(soloFile)) {
      const soloBranches = decodeLevelWaveTables(soloFile).branches;
      if (!isDeepStrictEqual(sibling.branches, soloBranches)) { sibling.branches = soloBranches; changes.push('waves ' + spec.soloId + ': branch table refreshed'); }
    }
    // the rounds: every first/second-season entry of this level becomes this season's template
    const legacy = new RegExp('^act[12]autochess_' + spec.levelSuffix + '(_s)?$');
    for (const [modeId, mode] of Object.entries(config.modes)) {
      const want = mode.type === 'SINGLE' ? spec.soloId : spec.id;
      for (const [round, cfg] of Object.entries(mode.rounds || {})) {
        const map = cfg && cfg.bossTemplates;
        if (!map || typeof map[spec.bossId] !== 'string' || !legacy.test(map[spec.bossId])) continue;
        map[spec.bossId] = want;
        changes.push('config ' + modeId + ' R' + round + ' ' + spec.bossId + ' -> ' + want);
      }
    }
    // the boss record's per-mode templates follow the config (it kept the earlier seasons' entries)
    for (const [modeId, entry] of Object.entries(boss.templates || {})) {
      const mode = config.modes[modeId];
      let target;
      if (mode) {
        const hit = Object.entries(mode.rounds || {}).find(([, cfg]) => cfg && cfg.bossTemplates && typeof cfg.bossTemplates[spec.bossId] === 'string');
        if (!hit) continue;
        target = {round: Number(hit[0]), template: hit[1].bossTemplates[spec.bossId]};
      } else {
        target = {round: entry.round, template: /single/.test(modeId) ? spec.soloId : spec.id};
      }
      if (entry.round === target.round && entry.template === target.template) continue;
      entry.round = target.round;
      entry.template = target.template;
      changes.push('bosses ' + spec.bossId + '.templates.' + modeId + ' -> ' + target.template);
    }
    // the new template's escort list (the other seasons' entries stay as imported)
    const record = waves[spec.id];
    if (record) {
      const escorts = record.spawns.filter((s) => s.key !== boss.enemyKey).map((s) => ({key: s.key, slot: s.slot || null, count: s.count}));
      boss.escortsByTemplate = boss.escortsByTemplate || {};
      if (!isDeepStrictEqual(boss.escortsByTemplate[spec.id], escorts)) {
        boss.escortsByTemplate[spec.id] = escorts;
        changes.push('bosses ' + spec.bossId + '.escortsByTemplate.' + spec.id);
      }
    }
  }
  // usedBy: derived metadata (the old import pushed on every run, leaving duplicates)
  const beforeUsedBy = new Map(Object.entries(waves).map(([id, w]) => [id, JSON.stringify(w.usedBy)]));
  deriveUsedBy(waves, config);
  for (const [id, w] of Object.entries(waves)) if (beforeUsedBy.get(id) !== JSON.stringify(w.usedBy)) changes.push('waves ' + id + '.usedBy');
  const errors = usedByErrors(waves, config);
  const hashes = {};
  if (errors.length) return {changes, errors, hashes};
  if (!check) {
    for (const [name, file] of Object.entries(files)) {
      const text = JSON.stringify(loaded[name].value, null, 2) + String.fromCharCode(10);
      if (text === loaded[name].text) continue;
      if (fs.readFileSync(file, 'utf8') !== loaded[name].text) throw new Error(file + ' changed while this ran; run again');
      fs.writeFileSync(file, text);
      hashes[name] = createHash('sha256').update(text).digest('hex');
    }
  }
  return {changes, errors, hashes};
}

// 本文件既是被其它工具（tools/repair-third-missing-boss-waves.mjs）引用的模块，也是命令行导入器：
// 只有直接运行它时才执行两段 CLI 主流程，import 只拿到导出的函数。
const IS_MAIN = !!process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
const ARGV = process.argv.slice(2);
if (IS_MAIN && (ARGV.includes('--templates') || ARGV.includes('--check'))) {
  const check = ARGV.includes('--check');
  const levelsArg = ARGV.find((a) => !a.startsWith('-'));
  const levels = levelsArg ? path.resolve(levelsArg) : path.join(root, '../gamedata/client/levels');
  const out = planBossTemplates({levels, check});
  for (const c of out.changes) console.log((check ? 'stale: ' : 'change: ') + c);
  for (const e of out.errors) console.error('  x ' + e);
  for (const [name, sha] of Object.entries(out.hashes)) console.log('wrote data/versions/act3autochess-v3_1/' + name + '.json sha256 ' + sha);
  if (out.errors.length) process.exit(1);
  if (check) {
    if (out.changes.length) { console.error(out.changes.length + ' field(s) are stale - run node tools/import-third-bosses.mjs --templates'); process.exit(1); }
    console.log('Third-season boss templates, boss_4 round wiring and every boss / hidden usedBy are up to date');
    process.exit(0);
  }
  if (!out.changes.length) console.log('Nothing to do: third-season boss templates, boss_4 round wiring and usedBy are up to date');
  process.exit(0);
}
if (IS_MAIN) {
const databaseFile=path.join(root,'.cache/enemy_database.json');
if(!fs.existsSync(databaseFile)){
  const r=await fetch('https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/levels/enemydata/enemy_database.json');
  if(!r.ok)throw Error('enemy_database: '+r.status);
  save(databaseFile,await r.json());
}
const db=read(databaseFile).enemies;
const hb=new FB(path.join(client,'excel/enemy_handbook_table493349'));
const handbook=hb.dict(hb.root,1);
const enemies=read(path.join(dir,'enemies.json')),bosses=read(path.join(dir,'bosses.json')),waves=read(path.join(dir,'waves.json')),config=read(path.join(dir,'config.json'));
const assetsPath=path.join(root,'data/assets.json'),assets=read(assetsPath);
const backup=path.join(root,'.cache/third-boss-backup');fs.mkdirSync(backup,{recursive:true});
const backupCfg=fs.existsSync(path.join(backup,'config.json'))?read(path.join(backup,'config.json')):null;
for(const name of ['enemies','bosses','waves','config'])if(!fs.existsSync(path.join(backup,name+'.json')))fs.copyFileSync(path.join(dir,name+'.json'),path.join(backup,name+'.json'));
// The Hidden Core's own leaders are separate boss records (boss_15/boss_16) spawned by the h08_05/h08_06 levels.
const specs=[
  {bossId:'boss_12',key:'enemy_9035_acspider',level:'act3autochess_h07_09',sort:8,model:'enemy_9035_acspider'},
  {bossId:'boss_13',key:'enemy_9037_aceel',level:'act3autochess_h07_10',sort:9,model:'enemy_9037_aceel'},
  {bossId:'boss_17',key:'enemy_2124_dyjsfg',level:'act3autochess_h07_11',sort:10,model:'enemy_2124_dyjsfg'},
  {bossId:'boss_15',key:'enemy_9035_acspider_2',level:'act3autochess_h08_05',sort:8,hidden:true,model:'enemy_9035_acspider_2',base:'enemy_9035_acspider',parts:['enemy_9036_acweb']},
  {bossId:'boss_16',key:'enemy_9037_aceel_2',level:'act3autochess_h08_06',sort:9,hidden:true,model:'enemy_9037_aceel',base:'enemy_9037_aceel'},
];
const forced=new Set([...specs.map(s=>s.key),'enemy_9036_acweb']);
const keys=[...forced];
function enemy(key){
  if(enemies[key]&&!forced.has(key))return;
  const raw=db.find(e=>e.Key===key)?.Value[0]?.enemyData;if(!raw)throw Error('Missing database '+key);
  const h=handbook[key];if(!h)throw Error('Missing handbook '+key);
  const val=(k,d=0)=>raw[k]?.m_defined?raw[k].m_value:d;
  const attr=(k,d=0)=>raw.attributes[k]?.m_defined?raw.attributes[k].m_value:d;
  const bb=rows=>Object.fromEntries((rows||[]).filter(x=>x.valueStr==null).map(x=>[x.key,x.value]));
  const bs=rows=>Object.fromEntries((rows||[]).filter(x=>x.valueStr!=null).map(x=>[x.key,x.valueStr]));
  const descRaw=hb.string(h,6),abilities=hb.array(h,13).map(t=>plain(hb.string(t,0)));
  enemies[key]={key,name:hb.string(h,4),level:0,rank:val('levelType','NORMAL'),handbookIndex:hb.string(h,1),desc:plain(descRaw),descRaw,applyWay:val('applyWay','NONE'),
    stats:{maxHp:attr('maxHp'),atk:attr('atk'),def:attr('def'),res:attr('magicResistance'),moveSpeed:attr('moveSpeed'),bat:attr('baseAttackTime',1),aspd:attr('attackSpeed',100),rangeRadius:Math.max(0,val('rangeRadius')),rawRangeRadius:val('rangeRadius'),blockCnt:attr('blockCnt',1),massLevel:attr('massLevel'),lpr:val('lifePointReduce',1),hpRecoveryPerSec:attr('hpRecoveryPerSec'),elementRes:attr('epResistance'),elementDmgRes:attr('epDamageResistance'),hitRatePhys:attr('damageHitratePhysical',1),hitRateArts:attr('damageHitrateMagical',1),dmgType:key.includes('aceel')?'arts':'phys',dmgTypes:[key.includes('aceel')?'arts':'phys'],motion:val('motion','WALK'),immunities:Object.fromEntries(['stun','silence','sleep','frozen','levitate'].map(k=>[k,attr(k+'Immune',false)])),otherImmunities:['disarmedCombat','feared','palsy','attract','teleport'].filter(k=>attr(k+'Immune',false)),tauntLevel:attr('tauntLevel')},
    abilities,talents:{bb:bb(raw.talentBlackboard),bbStr:bs(raw.talentBlackboard)},skills:(raw.skills||[]).map(s=>({key:s.prefabKey,prefabKey:s.prefabKey,priority:s.priority,cooldown:s.cooldown,initCooldown:s.initCooldown,spCost:s.spCost,bb:bb(s.blackboard),bbStr:bs(s.blackboard)})),notCountInTotal:val('notCountInTotal',false),tags:val('enemyTags',[]),isFlyEnemy:false,tokenOnly:key==='enemy_9036_acweb',season3:true};
}
for(const key of keys)enemy(key);
// The client level schema has added fields since act1: use typed reads, never
// guess scalars as pointers (small counts/HP values can resemble offsets).
function level(id,boss){
  const f=new FB(path.join(client,'levels','level_'+id+'.bin'));
  // Official level coordinates are the 6x17 level's own; the engine plays the 21-column boss prefab (+[1,2]) and its
  // checkpoints are typed (0 move, 1 wait, 5 disappear, 6 appear, 8 patrol). repair-third-boss-routes.mjs owns that
  // decode — the same function the data repair and its regression test use.
  const routes=repairBossTemplate(id,f.b,BOSS_ROUTE_OFFSET);
  // Native action table: field 0 is the action type (0 SPAWN, 6 ACTIVATE_PREDEFINED — 昆图斯's 断裂生殖 branch
  // activates the level's predefined trap devices that way). The earlier decoder filtered on the boolean beside it and
  // wrote every record as a spawn, so those activation entries lost their action type and shared/plugins/validate.js
  // read the device aliases (trap_039_dstnta#N) as missing enemies. The earlier seasons' data carries the type as an
  // `action` field, and server/sim/content/bosses.js branchSpawn skips non-SPAWN actions — keep it the same way.
  const ACTION_TYPES = new Map([[0, null], [6, 'ACTIVATE_PREDEFINED']]);
  const actionType=(t)=>ACTION_TYPES.has(f.int(t,0))?ACTION_TYPES.get(f.int(t,0)):`UNKNOWN_${f.int(t,0)}`;
  const action=(t,time=0)=>{const key=f.string(t,2);const type=actionType(t);return {time:time+f.float(t,4),key,count:f.int(t,3,1),interval:f.float(t,5),routeIndex:f.int(t,6),...(type?{action:type}:{}),...(key===boss.key?{tag:'boss'}:{})};};
  const fragments=(tables)=>{let time=0,out=[];for(const w of tables){time+=f.float(w,0);for(const fr of f.array(w,3)){time+=f.float(fr,0);out.push(...f.array(fr,1).filter(a=>f.byte(a,1)===1&&!actionType(a)).map(a=>action(a,time)));}}return out;};
  const branches=Object.fromEntries(f.array(f.root,15).map(t=>[f.string(t,0),f.array(f.ref(t,1),0).map(fr=>f.array(fr,1).filter(a=>f.byte(a,1)===1).map(a=>action(a)))]));
  const spawns=fragments(f.array(f.root,14));
  if(!spawns.some(s=>s.key===boss.key))throw Error('Leader missing from native wave '+id);
  // Register all real native escorts, retaining their own attributes/blackboards.
  for(const s of [...spawns,...Object.values(branches).flat(2)])if(s.key.startsWith('enemy_')){enemy(s.key);if(!keys.includes(s.key))keys.push(s.key);}
  return {id,kind:'boss',solo:id.endsWith('_s'),bossId:boss.bossId,maxPlayTime:120,dp:{init:10,perSec:1,max:99},characterLimit:8,moveMultiplier:.5,bgm:f.string(f.root,3),routes:routes.routes,extraRoutes:routes.extraRoutes,spawns,branches,overrides:{},devices:[],totalCount:spawns.reduce((n,s)=>n+s.count,0),slotCounts:{},usedBy:[],source:'client act3autochess native level',routeSource:routes.routeSource,routeOffset:routes.routeOffset};
}
const activity=new FB(path.join(client,'excel/activity_table071163'));
// Validated season table anchor used by the existing third-season extraction.
const bossRows=activity.dict(4608796,33);
function bossRecord(spec,hidden){
  const e=enemies[spec.key],t=bossRows[spec.bossId];if(!t)throw Error('Missing boss row '+spec.bossId);
  const hpByMode=Object.fromEntries(activity.array(t,3).map(p=>[activity.string(p,0),activity.int(p,1)]));
  return {bossId:spec.bossId,enemyKey:spec.key,handbookId:spec.key,name:e.name,sortId:spec.sort,weight:activity.int(t,2),hidden,
    bloodPoint:{FUNNY:hpByMode.mode_multi_funny,NORMAL:hpByMode.mode_multi_normal,HARD:hpByMode.mode_multi_hard,ABYSS:hpByMode.mode_multi_abyss},
    bloodPointByMode:hpByMode,lpr:e.stats.lpr,templates:{},escortsByTemplate:{},parts:spec.parts||[],abilities:e.abilities,season3:true};
}
function escorts(spec,w){return w.spawns.filter(s=>s.key!==spec.key).map(s=>({key:s.key,slot:s.slot||null,count:s.count}));}
// Visible leaders: the Final Assault rounds.
for(const spec of specs.filter(s=>!s.hidden)){
  const boss=bossRecord(spec,false);
  for(const solo of [false,true]){
    const id=`${spec.level}${solo?'_s':''}`,w=level(id,spec);waves[id]=w;
    boss.escortsByTemplate[id]=escorts(spec,w);
    for(const [modeId,mode]of Object.entries(config.modes)){
      if(modeId.startsWith('mode_training')||(mode.type==='SINGLE')!==solo)continue;
      const round=mode.bossRound||mode.lastRound||14;
      if(!mode.rounds?.[String(round)]?.bossTemplates)continue;
      boss.templates[modeId]={round,template:id};
      mode.rounds[String(round)].bossTemplates[spec.bossId]=id;mode.bossWeights[spec.bossId]=boss.weight;
    }
  }
  bosses[spec.bossId]=boss;
}
// Hidden Core leaders: each has its own boss record, its own h08 level and its own pool weight.
// Keep the existing hidden pool (the earlier seasons' hidden leaders) and add this season's two.
for(const mode of Object.values(config.modes)){
  const hr=mode.hiddenRound;
  if(!Number.isInteger(hr)||!mode.rounds?.[String(hr)])continue;
  const old=backupCfg?.modes?.[mode.modeId];
  mode.hiddenBossWeights=mode.hiddenBossWeights||{};
  mode.rounds[String(hr)].bossTemplates=mode.rounds[String(hr)].bossTemplates||{};
  for(const [key,w]of Object.entries(old?.hiddenBossWeights||{}))if(!(key in mode.hiddenBossWeights))mode.hiddenBossWeights[key]=w;
  for(const [key,t]of Object.entries(old?.rounds?.[String(hr)]?.bossTemplates||{}))if(!(key in mode.rounds[String(hr)].bossTemplates))mode.rounds[String(hr)].bossTemplates[key]=t;
}
for(const spec of specs.filter(s=>s.hidden)){
  const boss=bossRecord(spec,true);
  for(const solo of [false,true]){
    const id=`${spec.level}${solo?'_s':''}`,w=waves[id]||level(id,spec);waves[id]=w;
    boss.escortsByTemplate[id]=escorts(spec,w);
    for(const [modeId,mode]of Object.entries(config.modes)){
      const hr=mode.hiddenRound;
      if(modeId.startsWith('mode_training')||!Number.isInteger(hr)||!mode.rounds?.[String(hr)])continue;
      if((mode.type==='SINGLE')!==solo)continue;
      boss.templates[modeId]={round:hr,template:id};
      mode.rounds[String(hr)].bossTemplates[spec.bossId]=id;
      mode.hiddenBossWeights[spec.bossId]=boss.weight;
    }
  }
  bosses[spec.bossId]=boss;
}
// Legacy phase names kept for the existing checks/UI (the protocol levels replaced mode_single_normal/hard).
for(const boss of Object.values(bosses)){
  for(const alias of ['mode_single_normal','mode_single_hard']){
    const from=boss.templates.mode_single_14;
    if(from&&!boss.templates[alias])boss.templates[alias]={...from};
  }
}
// Icons and Spine models; the icon remains a valid fallback for the hidden leaders.
for(const key of keys){
  const entry=assets.enemies[key]||{};
  const spec=specs.find(s=>s.key===key);
  if(!entry.icon){
    if(spec?.base){entry.icon=assets.enemies[spec.base].icon;entry.iconFallback=spec.base;}
    else if(key==='enemy_9036_acweb'){entry.icon=assets.enemies.enemy_9035_acspider.icon;entry.iconFallback='enemy_9035_acspider';}
    else {const rel='enemy/icon/'+key+'.png',dest=path.join(root,'public/assets',rel);const r=await fetch('https://raw.githubusercontent.com/yuanyan3060/ArknightsGameResource/main/enemy/'+key+'.png');if(!r.ok)throw Error('Icon '+key+': '+r.status);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,Buffer.from(await r.arrayBuffer()));entry.icon='/assets/'+rel;}
  }
  assets.enemies[key]=entry;
}
for(const spec of specs){
  const key=spec.key,modelKey=spec.model||key;
  if(modelKey!==key){assets.enemies[key].spine={...assets.enemies[modelKey].spine};continue;}
  const modelDir=path.join(root,'public/assets/spine/enemy',key);fs.mkdirSync(modelDir,{recursive:true});
  for(const ext of ['skel','atlas','png']){
    const name=key+'.'+ext,target=path.join(modelDir,name);
    if(!fs.existsSync(target)){const r=await fetch('https://torappu.prts.wiki/assets/enemy_spine/'+key+'/'+name);if(!r.ok)throw Error('Spine '+name+': '+r.status);fs.writeFileSync(target,Buffer.from(await r.arrayBuffer()));}
  }
  const atlasFile=path.join(modelDir,key+'.atlas');
  const normalized=normalizeAtlas(fs.readFileSync(atlasFile,'utf8'),{pma:true});
  fs.writeFileSync(atlasFile,normalized.text);
  const meta=parseSkel(fs.readFileSync(path.join(modelDir,key+'.skel'))),prefix='/assets/spine/enemy/'+key+'/';
  const anims=resolveRoles(meta.animations,{durations:meta.durations,numberedSkills:true});
  if(key==='enemy_9037_aceel'){
    // Database order: PowerAtk, Discharge, ShieldGen. Model numbering differs.
    [anims.skills[0],anims.skills[1]]=[anims.skills[1],anims.skills[0]];
  }
  assets.enemies[key].spine={skel:prefix+key+'.skel',atlas:prefix+key+'.atlas',textures:[prefix+key+'.png'],pma:true,anims,animations:meta.durations,events:meta.events,hits:meta.hits,bounds:meta.bounds};
}
// usedBy is derived metadata: one assignment for every boss / hidden template, never a push (a re-import stays stable).
deriveUsedBy(waves,config);
for(const [name,value]of Object.entries({enemies,bosses,waves,config})){save(path.join(dir,name+'.json'),value);if(name!=='enemies')console.log(name+'.json sha256 '+createHash('sha256').update(fs.readFileSync(path.join(dir,name+'.json'))).digest('hex'));}
save(assetsPath,assets);
save(path.join(root,'docs/research/third-boss-import.json'),{season:'act3autochess@V3_1',bosses:specs,source:{handbook:'client/excel/enemy_handbook_table493349',waves:'client/levels/level_act3autochess_h07_{09,10,11}{,_s}.bin and h08_{05,06}{,_s}.bin',pools:'client/excel/activity_table071163 bossInfoDict',attributes:'https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/levels/enemydata/enemy_database.json',models:'https://torappu.prts.wiki/assets/enemy_spine/'},scope:'Final Assault and Hidden Core leaders.',fallbacks:[{id:'enemy_9036_acweb',field:'icon',uses:'enemy_9035_acspider'},{id:'enemy_9035_acspider_2',field:'icon',uses:'enemy_9035_acspider'},{id:'enemy_9037_aceel_2',field:'spine',uses:'enemy_9037_aceel'}]});
console.log({bosses:specs.map(s=>bosses[s.bossId].name),visible:specs.filter(s=>!s.hidden).length,hidden:specs.filter(s=>s.hidden).length,enemies:keys.length});
}
