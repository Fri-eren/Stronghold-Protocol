import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const p='data/versions/act3autochess-v3_1/',read=n=>JSON.parse(fs.readFileSync(p+n+'.json')),save=(n,d)=>fs.writeFileSync(p+n+'.json',JSON.stringify(d,null,2)+'\n');
const source=JSON.parse(fs.readFileSync('../干员数据/s3_modes.json')).modes,c=read('config'),w=read('waves'),bosses=read('bosses'),stages=read('stages');
const originals=structuredClone(c.modes);fs.mkdirSync('.cache/third-modes-backup',{recursive:true});if(!fs.existsSync('.cache/third-modes-backup/config.json'))fs.copyFileSync(p+'config.json','.cache/third-modes-backup/config.json');
const backup=JSON.parse(fs.readFileSync('.cache/third-modes-backup/config.json')).modes;
const effectSource=JSON.parse(fs.readFileSync('../干员数据/band_effects.json')).effects;
function percent(id,label){
 const text=effectSource[id]?.desc;
 const match=text?.match(new RegExp(label+'([+-]\\d+(?:\\.\\d+)?)%'));
 if(!match)throw Error('Missing source multiplier '+id+': '+label);
 return 1+Number(match[1])/100;
}
const scaleRules={
 attackStep:percent('aceffect_enemy_3','攻击力'),hpStep:percent('aceffect_enemy_3','最大生命值'),
 normalAtk:percent('aceffect_enemy_5','攻击力'),normalHp:percent('aceffect_enemy_5','最大生命值'),
 hardAtk:percent('aceffect_enemy_4','攻击力'),hardHp:percent('aceffect_enemy_4','最大生命值'),
 supply:percent('aceffect_enemy_2','最大生命值'),supplyII:percent('aceffect_enemy_2_2','最大生命值'),
 speed:percent('aceffect_enemy_1','移动速度'),
};
for(const id of ['mode_single_normal','mode_single_hard'])delete c.modes[id];
for(let n=1;n<=20;n++){
 const id='mode_single_'+n,s=source[id],tier=n<=3?'FUNNY':n<=8?'NORMAL':'HARD',base=structuredClone(backup['mode_single_'+(tier==='FUNNY'?'normal':tier.toLowerCase())]||backup.mode_single_hard);
 Object.assign(base,{modeId:id,name:s.name,code:s.code,sortId:10+n,type:'SINGLE',difficulty:String(n),color:'#'+s.color,iconId:s.iconId,desc:s.unlockText||'独立模拟规程等级'+n,unlockText:s.unlockText,protocolLevel:n,coef:s.coef,certificationRate:Math.round(s.coef*100),simulationStrength:n-1,lastRound:14,bossRound:14,hiddenRound:n>=5?15:null,effectDescList:[`认证获取效率 ${Math.round(s.coef*100)}%`,`模拟强度 +${n-1}`]});
 if(n<5){base.hiddenBossWeights={};delete base.rounds['15'];}
 for(const row of s.rounds){
  if(row.round===15&&n<5)continue;
  let r=base.rounds[String(row.round)];if(!r)r=structuredClone(backup.mode_single_hard.rounds[String(row.round)]);
  if(!r)continue;r.prepTimeData=row.prepTime;
  if(!r.isBoss&&!r.isHidden){let key=row.levels[0]?.replace(/^level_/,'').toLowerCase();if(w[key])r.template=key;}
  base.rounds[String(row.round)]=r;
 }
 c.modes[id]=base;
 const initial=tier==='HARD'?{atk:scaleRules.hardAtk,hp:scaleRules.hardHp}:{atk:scaleRules.normalAtk,hp:scaleRules.normalHp};
 for(const entry of Object.values(base.enemyScale)){
  // Keep the existing trigger schedule. Rebuild, rather than multiplying the
  // previous rounded totals, so repeated imports cannot compound the change.
  entry.atk=Number((initial.atk*scaleRules.attackStep**entry.kAtk).toFixed(9));
  entry.hp=Number((initial.hp*scaleRules.hpStep**entry.kHp).toFixed(9));
  if(entry.supplyHp&&entry.supplyHp!==1)throw Error('Unmapped supply stacks in solo mode '+id);
  if(entry.speed!==1)throw Error('Unmapped speed stacks in solo mode '+id);
 }
 base.enemyScaleSource={file:'干员数据/band_effects.json',initialEffect:tier==='HARD'?'aceffect_enemy_4':'aceffect_enemy_5',stackEffect:'aceffect_enemy_3',schedule:'Inherited round kAtk/kHp; third-season per-level trigger schedule is unavailable.',rules:scaleRules};
 c.bans[String(n)]=structuredClone(c.bans[tier]);
 for(const b of Object.values(bosses)){const t=b.templates?.mode_single_hard||b.templates?.mode_single_normal;if(t&&(!b.hidden||n>=5))b.templates[id]={...t};}
 for(const st of Object.values(stages))if(!st.modes||st.modes.some(m=>m.startsWith('mode_single_'))) {if(st.modes&&!st.modes.includes(id))st.modes.push(id);}
}
c.hiddenCore.difficulties=[...new Set([...c.hiddenCore.difficulties,...Array.from({length:16},(_,i)=>String(i+5))])];
// Read mode-specific boss HP as typed integers, including levels 16–20.
const buf=fs.readFileSync('../gamedata/client/excel/activity_table071163');
const ref=p=>p+buf.readUInt32LE(p),field=(t,n)=>{const v=t-buf.readInt32LE(t),o=4+n*2<buf.readUInt16LE(v)?buf.readUInt16LE(v+4+n*2):0;return o?t+o:0;};
const arr=(t,n)=>{const p=field(t,n);if(!p)return [];const v=ref(p);return Array.from({length:buf.readUInt32LE(v)},(_,i)=>ref(v+4+i*4));};
const str=(t,n)=>{const v=ref(field(t,n));return buf.toString('utf8',v+4,v+4+buf.readUInt32LE(v));};
for(const row of arr(4608796,33)){
 const id=str(row,0),p=field(row,1);if(!bosses[id]||!p)continue;const value=ref(p);
 bosses[id].bloodPointByMode=Object.fromEntries(arr(value,3).map(t=>[str(t,0),buf.readInt32LE(field(t,1))]));
}
// A mode may only name bonds this season has: the 独立模拟 levels are cloned from the second season's mode templates,
// which carried 拉特兰 (lateranoShip). 第三期 has 26 bonds and no 拉特兰, so a stale id would name a bond no record has
// (reference-gaps used to record those 25 as "gaps" instead of the residue they are).
const seasonBonds=read('bonds');let staleBondIds=0;
for(const mode of Object.values(c.modes))for(const key of ['activeBondIds','inactiveBondIds']){
 if(!Array.isArray(mode[key]))continue;
 const kept=mode[key].filter(id=>Object.hasOwn(seasonBonds,id));
 staleBondIds+=mode[key].length-kept.length;mode[key]=kept;
}
if(staleBondIds)console.log(`Dropped ${staleBondIds} bond id(s) this season does not have from the mode lists`);
save('config',c);save('bosses',bosses);save('stages',stages);
console.log('Registered solo protocol levels 1–20');
await import('./restore-third-abyss.mjs');
