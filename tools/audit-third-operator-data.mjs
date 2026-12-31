// Audit the supplied season-three roster against the records actually served by the game.
// Usage: node tools/audit-third-operator-data.mjs [source-directory]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const sourceDir=path.resolve(process.argv[2]||path.join(root,'../干员数据'));
const source=JSON.parse(fs.readFileSync(path.join(sourceDir,'operators.json'),'utf8'));
if(source.meta?.season!=='act3autochess@V3_1'||!Array.isArray(source.operators))throw Error('Expected a third-season V3_1 operator dataset');
const chess=JSON.parse(fs.readFileSync(path.join(root,'data/versions/act3autochess-v3_1/chess.json'),'utf8'));
const normalize=s=>String(s||'').replace(/\s/g,'');
const report={season:source.meta.season,source:'干员数据/operators.json',sourceMeta:source.meta,operators:source.operators.length,matched:0,skillsChecked:0,mismatches:[],sourceGaps:[]};
for(const o of source.operators){
 const c=chess[o.chessId];
 if(!c){report.mismatches.push({name:o.name,field:'chessId',expected:o.chessId});continue;}
 report.matched++;
 for(const key of ['charId','name','tier','status','stats','rangeId','dmgType','attackKind']){
  if(o[key]==null){report.sourceGaps.push({name:o.name,field:key});continue;}
  if(JSON.stringify(c[key])!==JSON.stringify(o[key]))report.mismatches.push({name:o.name,field:key,expected:o[key],actual:c[key]});
 }
 if(JSON.stringify(c.bonds)!==JSON.stringify(o.bonds.map(b=>b.id)))report.mismatches.push({name:o.name,field:'bonds'});
 for(const trait of o.traits||[])if(!c.garrisonIds?.includes(trait.garrisonId))report.mismatches.push({name:o.name,field:'traits',id:trait.garrisonId});
 for(const skill of o.skills||[]){
  const actual=c.skills?.find(s=>s.index===skill.index);report.skillsChecked++;
  if(!actual||actual.name!==skill.name||normalize(actual.desc)!==normalize(skill.desc))report.mismatches.push({name:o.name,field:'skill',index:skill.index});
 }
}
const target=path.join(root,'docs/research/third-operator-data-audit.json');
fs.writeFileSync(target,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({operators:report.operators,matched:report.matched,skillsChecked:report.skillsChecked,mismatches:report.mismatches.length,sourceGaps:report.sourceGaps.length,report:target},null,2));
if(report.mismatches.length)process.exitCode=1;
