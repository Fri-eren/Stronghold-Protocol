import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {getVersionData} from '../server/data.js';
import {applyEnemyFields} from './repair-third-enemy-fields.mjs';
import {applyItemFieldRepairs, decodeOfficialItemTable, DEFAULT_SOURCE as ITEM_TABLE} from './repair-third-item-fields.mjs';
import {applyOfficialEnemyAttributes, decodeOfficialEnemyAttributes, DEFAULT_SOURCE as ENEMY_TABLE} from './repair-third-enemy-attributes.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const d=getVersionData('act3autochess@V3_1');
const a=JSON.parse(fs.readFileSync(path.join(root,'data/assets.json')));
const source=path.resolve(process.argv[2]||path.join(root,'../干员数据'));
const read=n=>JSON.parse(fs.readFileSync(path.join(source,n+'.json')));
let assets=0;
function asset(url){assert.ok(url,'Missing manifest URL');assert.ok(url.startsWith('/assets/'));const file=path.join(root,'public',url);const b=fs.readFileSync(file);assert.equal(b.subarray(1,4).toString(),'PNG');assets++;}
for(const b of Object.values(d.bands)){assert.ok(b.descRaw,b.bandId);assert.ok(d.effects[b.effectId],b.bandId);asset(a.bands[b.bandId]);}
for(const s of read('s3_items').items){const i=d.items[s.itemId];assert.ok(i,s.itemId);assert.equal(i.trapId,s.trapId);assert.equal(i.effectId,s.effectKey);assert.equal(i.name,read('s3_item_names')[s.itemId]);assert.ok(i.descRaw);assert.ok(i.tier>=1&&i.tier<=6);if(i.goldenId){assert.ok(d.items[i.goldenId]);assert.equal(d.items[i.goldenId].baseId,i.id);}asset(a.items[i.trapId]);}
// 第三期敌人的几个字段（名字、rawRangeRadius/rangeRadius、dmgType、能力文本、命中率、质量、等级）在导入中间产物
// 干员数据/s3_enemies.json、s3_enemy_names.json 里本身是错的（导入器读错字段位置/写死），官方值由客户端 79.2.0 的
// enemy_database / enemy_handbook 解码表回填到 tools/versions/act3autochess-v3_1/third-enemy-fields.json。因此这几项
// 以修补表为准比较 —— 用中间产物比较会把导入错误锁死（本工具曾经如此）。
const official=JSON.parse(fs.readFileSync(path.join(root,'tools/versions/act3autochess-v3_1/third-enemy-fields.json')));
for(const s of read('s3_enemies').enemies){
  const key=s.enemyId,e=d.enemies[key],patch=official.fields[key]||{};
  assert.ok(e,key);
  // 名字 / 射程 / 伤害类型 / 质量 / 命中率 / 等级：以官方快照（客户端 79.2.0 解码）为准；
  // 能力文本、天赋黑板、技能只要求「已回填」（修补工具对已有的非空值不覆盖，可能是有意整理过的文案）。
  if(patch.name)assert.equal(e.name,patch.name,key+': name');
  if(patch.rank)assert.equal(e.rank,patch.rank,key+': rank');
  for(const [k,v] of Object.entries(patch.stats||{})){assert.deepEqual(e.stats[k],v,key+': official '+k);}
  for(const [k,v] of Object.entries(s.known.stats||{})){        // 其余字段仍与导入中间产物一致
    if(patch.stats&&Object.hasOwn(patch.stats,k))continue;
    assert.deepEqual(e.stats[k],v,key+': '+k);
  }
  if(patch.talents)assert.ok(e.talents&&(Object.keys(e.talents.bb||{}).length>0||Object.keys(e.talents.bbStr||{}).length>0),key+': talents');
  if(patch.skills)assert.ok(Array.isArray(e.skills)&&e.skills.length>0,key+': skills');
  if(patch.abilities)assert.ok(Array.isArray(e.abilities)&&e.abilities.length===patch.abilities.length,key+': abilities line count');
  for(const k of ['maxHp','atk','def','res','moveSpeed','bat'])assert.ok(Number.isFinite(e.stats[k]),key+':'+k);
  asset(a.enemies[key]?.icon);
}
// 官方字段一处不差：修补工具应当已无事可做（防止导入/手改把官方值再冲掉）
assert.deepEqual(applyEnemyFields(d.enemies,official).changes,[],'repair-third-enemy-fields has work left');
// 对局内售价（官方 purchasePrice）与怪物数值属性（官方 randomEnemyAttributeDict）同样以客户端解码表为准；
// 客户端 activity_table 不在本机时跳过这两项（本工具本来就是需要本地官方源的维护检查，CI 不跑）。
if(fs.existsSync(ITEM_TABLE)&&fs.existsSync(ENEMY_TABLE)){
  const bytes=fs.readFileSync(ITEM_TABLE);
  assert.deepEqual(applyItemFieldRepairs(d.items,decodeOfficialItemTable(bytes)).changes,[],'repair-third-item-fields has work left (price/identifier/desc)');
  const attrs=decodeOfficialEnemyAttributes(fs.readFileSync(ENEMY_TABLE));
  assert.deepEqual(applyOfficialEnemyAttributes(d.enemies,attrs).changes,[],'repair-third-enemy-attributes has work left (beFactor/be/isFlyEnemy)');
  for(const [id,i] of Object.entries(d.items)){assert.ok(i.price>=1&&i.price<=6,id+': price');if(i.isGolden)assert.equal(i.price,5,id+': golden price');}
  console.log('official item prices and enemy attributes match the client decode ('+Object.keys(attrs).length+' attribute rows)');
}else{
  console.log('client activity_table not installed: skipped the official price / enemy-attribute comparison');
}
assert.equal(d.items.chess_item_3_03_e_a.name,'炎国短刀');assert.equal(d.enemies.enemy_1437_dsfull.stats.maxHp,14500);
assert.equal(d.bands.band_survive.effectId,'aceffect_band_101');
console.log(JSON.stringify({bands:Object.keys(d.bands).length,items:Object.keys(d.items).length,seasonEnemies:read('s3_enemies').enemies.length,assetReferencesChecked:assets,passed:true}));
