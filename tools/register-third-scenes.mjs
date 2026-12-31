// Register all authored scene variants and translate their cells into the engine's fixed board frame.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const groups=read(path.join(root,'.cache/third-map-scene-groups.json'));
const sourceDir=path.join(root,'.cache/third-map-native-source');fs.mkdirSync(sourceDir,{recursive:true});
const counts=[];
for(const [group,entries]of Object.entries(groups)){
 if(!group.startsWith('scene/act3'))continue;
 const id=group.slice(6),out=path.join(root,'public/assets/local',group),saved=path.join(sourceDir,id);fs.mkdirSync(saved,{recursive:true});
 let doc=read(path.join(out,'scene.json'));
 if(!doc.runtimeAdapterVersion){fs.copyFileSync(path.join(out,'scene.json'),path.join(saved,'scene.json'));fs.copyFileSync(path.join(out,'scene.bin'),path.join(saved,'scene.bin'));}
 doc=read(path.join(saved,'scene.json'));const bin=fs.readFileSync(path.join(saved,'scene.bin')),variant=Number(id.slice(-2));
 const buffers=[],chunks=[];let offset=0;
 for(const rec of doc.chunks){
  const verts=rec.verts,idxOffset=rec.offset+verts*36,sets=new Map();
  const position=i=>[bin.readFloatLE(rec.offset+i*12),bin.readFloatLE(rec.offset+i*12+4),bin.readFloatLE(rec.offset+i*12+8)];
  const index=i=>rec.index32?bin.readUInt32LE(idxOffset+i*4):bin.readUInt16LE(idxOffset+i*2);
  for(let k=0;k<rec.tris;k++){
   const ids=[index(k*3),index(k*3+1),index(k*3+2)],cx=ids.reduce((n,i)=>n+position(i)[0],0)/3;
   const group=rec.group==='inactive'?'inactive':variant===1&&cx>=11?'S3_PEN':variant===3?rec.group||'':'';
   const key=group;if(!sets.has(key))sets.set(key,{ids:[],indices:[],seen:new Map(),group});const set=sets.get(key);
   for(const i of ids){if(!set.seen.has(i)){set.seen.set(i,set.ids.length);set.ids.push(i);}set.indices.push(set.seen.get(i));}
  }
  for(const set of sets.values()){
   const n=set.ids.length;if(!n)continue;const wide=n>65535,outBuf=Buffer.alloc((n*36+set.indices.length*(wide?4:2)+3)&~3);const bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
   const dx=0,dy=variant===1?7:variant===2?8:0;
   for(let i=0;i<n;i++){
    const source=set.ids[i],p=position(source);p[0]+=dx;p[1]+=dy;
    for(let j=0;j<3;j++){outBuf.writeFloatLE(p[j],i*12+j*4);bounds[j]=Math.min(bounds[j],p[j]);bounds[j+3]=Math.max(bounds[j+3],p[j]);}
    for(const [start,bytes]of [[12,8],[20,8],[28,4],[32,4]])bin.copy(outBuf,n*start+i*bytes,rec.offset+verts*start+source*bytes,rec.offset+verts*start+(source+1)*bytes);
   }
   set.indices.forEach((v,i)=>wide?outBuf.writeUInt32LE(v,n*36+i*4):outBuf.writeUInt16LE(v,n*36+i*2));
   chunks.push({...rec,verts:n,tris:set.indices.length/3,index32:wide,group:set.group,offset,bounds:bounds.map(v=>Math.round(v*1000)/1000)});buffers.push(outBuf);offset+=outBuf.length;
  }
 }
 const baseId=id.replace(/_sub_\d+$/,'');
 doc={...doc,chunks,groups:[...new Set(chunks.map(c=>c.group).filter(Boolean))],binBytes:offset,runtimeAdapterVersion:3,groupRects:variant===1?{S3_PEN:[12,8,18,12]}:{},sourceVariant:id,bundle:`battle/prefabs/levelprefabs/activities/act3autochess/level_${baseId}/level_${id}/level_${id}.ab`};
 fs.writeFileSync(path.join(out,'scene.bin'),Buffer.concat(buffers));fs.writeFileSync(path.join(out,'scene.json'),JSON.stringify(doc));
 counts.push({id,chunks:chunks.length,bytes:offset});
}
// ten maps x three arenas in the upper half, twelve in the lower half (m07 / m08 arrived with V3_1_1)
const expected=Object.keys(groups).filter(g=>g.startsWith('scene/act3')).length;
if(counts.length!==expected)throw Error('Expected all '+expected+' scene variants, got '+counts.length);
const target=path.join(root,'data/local-assets.json'),local=read(target);fs.copyFileSync(target,path.join(root,'.cache/third-maps-backup/local-assets.json'));local.groups={...local.groups,...groups};local.count=Object.values(local.groups).reduce((n,g)=>n+Object.keys(g).length,0);fs.writeFileSync(target,JSON.stringify(local));
const reportFile=path.join(root,'docs/research/third-map-references.json'),report=read(reportFile);report.scenes=counts;report.adapter='Native fields translated to the engine 19×21 coordinate frame; normal/unite/boss select the corresponding scene and grid.';fs.writeFileSync(reportFile,JSON.stringify(report,null,2)+'\n');console.log({scenes:counts.length,chunks:counts.reduce((n,c)=>n+c.chunks,0)});
