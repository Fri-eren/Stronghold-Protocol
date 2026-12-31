// Merge supplied V3_1 references by stable identity; never pair equipment by a reused chess-item number.
// Run from any directory: node tools/import-third-content.mjs [source directory]
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const source=path.resolve(process.argv[2]||path.join(root,'../干员数据'));
const dir=path.join(root,'data/versions/act3autochess-v3_1');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const input=n=>read(path.join(source,n+'.json'));
const load=n=>read(path.join(dir,n+'.json'));
const backup=path.join(root,'.cache/third-content-backup');fs.mkdirSync(backup,{recursive:true});
const save=(p,value)=>{const rel=path.relative(root,p).replace(/[\\/]/g,'__');const old=path.join(backup,rel);if(fs.existsSync(p)&&!fs.existsSync(old))fs.copyFileSync(p,old);fs.writeFileSync(p,JSON.stringify(value,null,2)+'\n');};
const effects=load('effects'),bands=load('bands'),oldItems=load('items'),enemies=load('enemies');
const manifestPath=path.join(root,'data/assets.json'),manifest=read(manifestPath);
const sourceEffects=input('band_effects').effects,sourceItems=input('s3_items').items,sourceEnemies=input('s3_enemies').enemies;
const bandBackup=path.join(backup,'data__versions__act3autochess-v3_1__bands.json');
const previousBands=fs.existsSync(bandBackup)?read(bandBackup):bands;
const itemNames=input('s3_item_names'),enemyNames=input('s3_enemy_names');
const report={season:'act3autochess@V3_1',bands:0,items:0,enemies:0,assetsRegistered:0,downloads:0,pendingMechanics:[],missingAssets:[],removedLegacyReferences:[]};
const plain=s=>s.replace(/<[^>]*>/g,'');
const lines=s=>(typeof s==='string'?s:'').replace(/\\+n/g,'\n');
// Source text is authoritative. Existing blackboards are retained separately for implemented effects.
for(const [id,s] of Object.entries(sourceEffects))effects[id]={...(effects[id]||{effectId:id,buffs:[],params:{},partial:true}),name:s.name,desc:lines(s.desc),descRaw:lines(s.descRaw)};
// The local decoded client table provides exact band-to-effect links absent from the text-only reference.
const tablePath=path.join(root,'../tmp/s3_tables.json');
const bandRows=fs.existsSync(tablePath)?read(tablePath).bands:{};
for(const b of Object.values(bands)){
 const row=bandRows[b.bandId];
 if(row?.['0']===b.bandId && typeof row['6']==='string'){
  b.effectId=row['6'];
  if(typeof row['4']==='string'){b.descRaw=lines(row['4']);b.desc=plain(b.descRaw);}
  if(Number.isFinite(row['5'])&&row['5']>0&&row['5']<1000)b.totalHp=row['5'];
  if(Number.isFinite(row['7'])&&row['7']>0&&row['7']<100)b.victorCount=row['7'];
 }
 const effect=sourceEffects[b.effectId];
 if(effect){b.effectName=effect.name;if(!b.descRaw){b.descRaw=lines(effect.descRaw);b.desc=lines(effect.desc);}}
 const e=effects[b.effectId];
 const previous=previousBands[b.bandId];
 const preserved=previous?.effectName===b.effectName&&previous?.buffs?.length?previous:null;
 if(e?.buffs?.length){b.buffs=e.buffs;b.params=e.params||{};}
 else if(preserved){b.buffs=preserved.buffs;b.params=preserved.params||{};effects[b.effectId]={...e,buffs:b.buffs,params:b.params};}
 else{b.buffs=[];b.params={};b.partial=true;report.pendingMechanics.push({kind:'band',id:b.bandId,effectId:b.effectId});}
 if(Number.isFinite(row?.['1']))b.sortId=row['1'];
 else if(!Number.isFinite(b.sortId))b.sortId=Object.keys(bands).indexOf(b.bandId)+1;
 if(row?.['2']===1||row?.['2']===2)b.bandType=row['2'];
 if(Array.isArray(row?.['11']))b.bondIds=row['11'].filter(id=>typeof id==='string');
 report.bands++;
}
const oldItemBackup=path.join(backup,'data__versions__act3autochess-v3_1__items.json');
const originalItems=fs.existsSync(oldItemBackup)?read(oldItemBackup):oldItems;
const pool=[...Object.values(originalItems)];
for(const sub of fs.readdirSync(path.join(root,'data/versions'))){if(sub==='act3autochess-v3_1')continue;const f=path.join(root,'data/versions',sub,'items.json');if(fs.existsSync(f))pool.push(...Object.values(read(f)));}
pool.push(...Object.values(read(path.join(root,'data/items.json'))));
const items={};
for(const s of sourceItems){
 const golden=/_b$/.test(s.itemId),tier=Number(s.itemId.match(/^chess_item_(\d+)_/)?.[1]);
 if(!tier||!s.trapId||!s.effectKey)throw Error('Invalid source item '+s.itemId);
 const compatible=pool.find(i=>!i.partial&&i.trapId===s.trapId&&!!i.isGolden===golden&&i.effectId===s.effectKey);
 const e=effects[s.effectKey];const sourceEffect=sourceEffects[s.effectKey];
 if(!sourceEffect)throw Error('Missing effect text '+s.effectKey);
 const baseId=s.itemId.replace(/_[ab]$/,'_a');
 const c={...(compatible||{}),id:s.itemId,baseId,goldenId:golden?null:s.goldenId||null,isGolden:golden,trapId:s.trapId,iconId:s.trapId,
 name:itemNames[s.itemId]||sourceEffect.name,effectId:s.effectKey,effectName:sourceEffect.name,descRaw:lines(sourceEffect.descRaw),desc:lines(sourceEffect.desc),
 tier,identifier:s.tier,shopSortId:Number(s.itemId.match(/^chess_item_\d+_(\d+)/)?.[1]||0),
 itemType:compatible?.itemType||(/_m_/.test(s.itemId)?'MAGIC':'EQUIP'),price:compatible?.price??(tier<=2?1:tier<=4?2:3),// 占位估值（旧赛季同 trap 价 / 等级公式）：官方 purchasePrice 由 tools/repair-third-item-fields.mjs 回填
 mergeable:!!s.goldenId,upgradeNum:s.goldenId?2:null,upgradeChessId:s.goldenId||null,duration:compatible?.duration??-1,
 giveBondId:s.bond?.id||null,canGiveBond:compatible?.canGiveBond||false,
 buffs:compatible?.buffs||e?.buffs||[],params:compatible?.params||e?.params||{},category:compatible?.category||'SPECIAL',kind:compatible?.kind||'passive',season3:true};
 if(!compatible&&!e?.buffs?.length){c.partial=true;report.pendingMechanics.push({kind:'item',id:c.id,effectId:c.effectId});}
 items[c.id]=c;report.items++;
}
// Combo keys in inherited blackboards also carry old season item numbers.
function remapReferences(value,owner){
 if(!value||typeof value!=='object')return;
 for(const [key,v] of Object.entries(value)){
  if(typeof v==='string'&&v.startsWith('chess_item_')){
   const oldKey=originalItems[v]?v:v+'_a',old=originalItems[oldKey];
   const target=old&&Object.values(items).find(i=>i.trapId===old.trapId&&!!i.isGolden===!!old.isGolden);
   if(target)value[key]=/_[ab]$/.test(v)?target.id:target.id.replace(/_[ab]$/,'');
   else if(old&&key==='big_hammer'){delete value[key];report.removedLegacyReferences.push({owner,field:key,trapId:old.trapId});}
  }else remapReferences(v,owner);
 }
}
for(const i of Object.values(items)){
 // Clone before remapping so templates and the effect registry remain unchanged.
 i.buffs=structuredClone(i.buffs);i.params=structuredClone(i.params);
 remapReferences(i.buffs,i.id);remapReferences(i.params,i.id);
}
// 敌人属性只有图鉴与基础面板：beFactor / isFlyEnemy / level / summons 由 tools/repair-third-enemy-attributes.mjs 按官方 randomEnemyAttributeDict 回填。
for(const s of sourceEnemies){
 const k=s.enemyId;if(!s.known?.stats)throw Error('Missing enemy stats '+k);
 const previous=enemies[k];
 enemies[k]={...(previous||{}),...s.known,key:k,name:enemyNames[k]||s.name||s.known.name,season3:true};
 report.enemies++;
}
const jobs=[];
function addAsset(group,id,rel,urls=[]){
 const file=path.join(root,'public/assets',rel),url='/assets/'+rel;
 jobs.push({group,id,file,url,urls});
}
for(const s of Object.values(input('s3_band_icons').bands)){
 const from=path.resolve(source,s.file);if(!from.startsWith(source+path.sep))throw Error('Invalid source asset');
 const to=path.join(root,'public/assets/band',s.bandId+'.png');fs.mkdirSync(path.dirname(to),{recursive:true});fs.copyFileSync(from,to);
 manifest.bands[s.bandId]='/assets/band/'+s.bandId+'.png';report.assetsRegistered++;
}
for(const b of Object.values(bands))if(!manifest.bands[b.bandId])addAsset('bands',b.bandId,'band/'+b.bandId+'.png',['https://raw.githubusercontent.com/ArknightsAssets/ArknightsAssets2/cn/assets/dyn/ui/autochess/%5Buc%5Dautochesscommon/arts/bandicon/'+b.iconId+'.png']);
for(const id of new Set(Object.values(items).map(i=>i.trapId)))addAsset('items',id,'item/'+id+'.png',['https://raw.githubusercontent.com/ArknightsAssets/ArknightsAssets2/cn/assets/dyn/ui/autochess/%5Buc%5Dautochesscommon/arts/shopitemicon/'+id+'.png']);
for(const s of sourceEnemies){const id=s.enemyId,base=id.replace(/_\d+$/,'');addAsset('enemies',id,'enemy/icon/'+id+'.png',[id,base].map(k=>'https://raw.githubusercontent.com/yuanyan3060/ArknightsGameResource/main/enemy/'+k+'.png'));}
let cursor=0;
await Promise.all(Array.from({length:6},async()=>{while(cursor<jobs.length){const job=jobs[cursor++];
 if(!fs.existsSync(job.file)){for(const url of job.urls){try{const r=await fetch(url,{signal:AbortSignal.timeout(15000)});if(!r.ok)continue;const bytes=Buffer.from(await r.arrayBuffer());if(bytes.subarray(1,4).toString()!=='PNG')continue;fs.mkdirSync(path.dirname(job.file),{recursive:true});fs.writeFileSync(job.file,bytes);report.downloads++;break;}catch{}}}
 if(!fs.existsSync(job.file)){report.missingAssets.push({group:job.group,id:job.id});continue;}
 if(job.group==='enemies')manifest.enemies[job.id]={...(manifest.enemies[job.id]||{}),icon:job.url};else manifest[job.group][job.id]=job.url;
 report.assetsRegistered++;
}}));
for(const [n,v] of Object.entries({bands,items,enemies,effects}))save(path.join(dir,n+'.json'),v);
save(manifestPath,manifest);
const reportFile=path.join(root,'docs/research/third-content-import.json');save(reportFile,report);
console.log(JSON.stringify({...report,pendingMechanics:report.pendingMechanics.reduce((out,p)=>(out[p.kind]=(out[p.kind]||0)+1,out),{})},null,2));
