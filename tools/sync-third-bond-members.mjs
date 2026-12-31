import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {reportBondMembers} from '../shared/reportBondMembers.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dir=path.join(root,'data/versions/act3autochess-v3_1');
const chess=JSON.parse(fs.readFileSync(path.join(dir,'chess.json'),'utf8'));
const file=path.join(dir,'bonds.json'),bonds=JSON.parse(fs.readFileSync(file,'utf8'));
const counts={};
for(const bond of Object.values(bonds)){
 // Rebuild from the current season's canonical membership, independent of older generated lists.
 const members=reportBondMembers({...bond,members:null,visibleMembers:null},chess);
 bond.visibleMembers=members.map(c=>c.chessId);
 bond.members=Object.values(chess).filter(c=>!c.isGolden&&!c.isDiy&&c.bonds?.includes(bond.bondId)).map(c=>c.chessId);
 counts[bond.name]=members.length;
}
fs.writeFileSync(file,JSON.stringify(bonds,null,2)+'\n');
console.log(JSON.stringify(counts,null,2));
