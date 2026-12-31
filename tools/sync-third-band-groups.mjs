// Restore the client's general/bond strategy categories and related bonds.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const file=root+'data/versions/act3autochess-v3_1/bands.json';
const bands=JSON.parse(fs.readFileSync(file));
const rows=JSON.parse(fs.readFileSync(root+'../tmp/s3_tables.json')).bands;
const counts={general:0,bond:0};
for(const [index,band] of Object.values(bands).entries()){
  const row=rows[band.bandId];
  if(![1,2].includes(row?.['2']))throw Error('Missing client strategy category: '+band.bandId);
  band.bandType=row['2'];
  band.sortId=Number.isFinite(row['1'])?row['1']:index+1;
  band.bondIds=Array.isArray(row['11'])?row['11'].filter(id=>typeof id==='string'):[];
  counts[band.bandType===2?'bond':'general']++;
}
fs.writeFileSync(file,JSON.stringify(bands,null,2)+'\n');
console.log(counts);
