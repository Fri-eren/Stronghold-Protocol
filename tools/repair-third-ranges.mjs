// Fill the grids required by the loadout detail's attack-range preview from official range IDs.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const target=root+'data/versions/act3autochess-v3_1/chess.json';
const chess=JSON.parse(fs.readFileSync(target));
const ranges=JSON.parse(fs.readFileSync(root+'../gamedata/official/excel/range_table.json'));
const characters=JSON.parse(fs.readFileSync(root+'../gamedata/official/excel/character_table.json'));
const branches=JSON.parse(fs.readFileSync(root+'../gamedata/official/excel/uniequip_table.json')).subProfDict;
let filled=0,descriptions=0;
for(const c of Object.values(chess)){
  c.subProfessionName ||= branches[c.subProfessionId]?.subProfessionName;
  const character=characters[c.charId];
  if(!c.trait && character?.description){
    const candidates=character.trait?.candidates || [];
    const phase=c.status?.phase ?? 0,level=c.status?.level ?? 1;
    const candidate=candidates.filter(x=>Number(String(x.unlockCondition?.phase ?? 'PHASE_0').replace('PHASE_',''))<=phase && (x.unlockCondition?.level ?? 1)<=level).at(-1);
    const descRaw=candidate?.overrideDescrip || character.description;
    c.trait={descRaw,desc:descRaw.replace(/<[^>]*>/g,''),bb:Object.fromEntries((candidate?.blackboard||[]).map(x=>[x.key,x.value])),bbStr:{},rangeGrid:null};
    descriptions++;
  }
  for(const rec of [c,...(c.skills||[]),c.skill].filter(Boolean)){
  if(!rec.rangeGrid?.length && ranges[rec.rangeId]?.grids){
    rec.rangeGrid=ranges[rec.rangeId].grids.map(g=>[g.row,g.col]);filled++;
  }
  }
}
fs.writeFileSync(target,JSON.stringify(chess,null,2)+'\n');
console.log({rangeGridsFilled:filled,branchDescriptionsFilled:descriptions});
