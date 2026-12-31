// Run from the project root. Reads the adjacent official game tables; preserves existing combat stats.
import fs from 'node:fs';
const dir='data/versions/act3autochess-v3_1/';
const chars=JSON.parse(fs.readFileSync('../gamedata/official/excel/character_table.json'));
const skills=JSON.parse(fs.readFileSync('../gamedata/official/excel/skill_table.json'));
const chess=JSON.parse(fs.readFileSync(dir+'chess.json'));
fs.mkdirSync('.cache/ui-backup',{recursive:true});if(!fs.existsSync('.cache/ui-backup/third-chess.json'))fs.copyFileSync(dir+'chess.json','.cache/ui-backup/third-chess.json');
const manifest=JSON.parse(fs.readFileSync('data/assets.json'));const icons=new Set();let repaired=0;
for(const c of Object.values(chess)){
 const char=chars[c.charId];if(!char||c.skills?.length)continue;
 c.skills=char.skills.map((pick,index)=>{const def=skills[pick.skillId];const level=def?.levels?.[Math.max(0,(c.status?.skillLevel||4)-1)];if(!level)return null;
 const bb=Object.fromEntries((level.blackboard||[]).map(x=>[x.key.toLowerCase(),x.value]));
 const desc=level.description.replace(/\\n/g,'\n').replace(/\{(-?)([\w.@\[\]]+)(?::([^}]+))?\}/g,(all,neg,key,fmt)=>{let value=bb[key.toLowerCase()];if(value==null)return all;if(neg)value=-value;return fmt?.includes('%')?`${Math.round(value*100)}%`:String(Math.round(value*100)/100);});
 const iconId=def.iconId||pick.skillId;icons.add(iconId);
 return {skillId:pick.skillId,iconId,index,name:level.name,level:c.status?.skillLevel||4,descRaw:desc,desc:desc.replace(/<[^>]*>/g,''),skillType:level.skillType,durationType:level.durationType,duration:level.duration,spType:level.spData.spType,spCost:level.spData.spCost,initSp:level.spData.initSp,maxChargeTime:level.spData.maxChargeTime,increment:level.spData.increment,bb,bbStr:{},rangeId:level.rangeId,prefabId:level.prefabId,isDefault:index===(c.backup?.skillIndex??0)};
 }).filter(s => s && Number(char.skills[s.index]?.unlockCond?.phase?.replace('PHASE_', '') ?? 0) <= (c.status?.phase ?? 2));
 if(c.skills.length){c.skill=c.skills.find(s=>s.isDefault)||c.skills[0];c.assets={...(c.assets||{}),skillIcon:c.skill.iconId};repaired++;}
}
fs.writeFileSync(dir+'chess.json',JSON.stringify(chess,null,2)+'\n');
const failures=[];const jobs=[...icons];let pos=0;
await Promise.all(Array.from({length:8},async()=>{while(pos<jobs.length){const id=jobs[pos++];const file='public/assets/skill/'+id+'.png';if(!fs.existsSync(file)){try{const url='https://raw.githubusercontent.com/yuanyan3060/ArknightsGameResource/main/skill/skill_icon_'+encodeURIComponent(id)+'.png';const r=await fetch(url,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error(r.status);fs.writeFileSync(file,Buffer.from(await r.arrayBuffer()));}catch(e){failures.push(id);continue;}}manifest.skills[id]='/assets/skill/'+id+'.png';}}));
fs.writeFileSync('data/assets.json',JSON.stringify(manifest,null,2)+'\n');console.log({repaired,icons:icons.size,failures});
