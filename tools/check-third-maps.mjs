import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {getVersionData} from '../server/data.js';import {Battle} from '../server/sim/Battle.js';import {GameData} from '../server/match/gamedata.js';import {setupMatchWaves} from '../server/match/waves.js';import {createRng} from '../server/sim/rng.js';
import {stageForKind} from '../shared/stageVariant.js';
import {buildBoard,areaFor} from '../public/js/render/board3d/layout.js';
import {buildDeployMap,fieldTile} from '../server/match/board.js';
import {deployMap} from '../public/js/ui/gameLogic/placement.js';
// the build to check: the upper half by default; the lower half also fields m07 / m08 (VERSION=act3autochess@V3_1_1)
const VERSION=process.argv.slice(2).find((a)=>!a.startsWith('-'))||process.env.SP_STAGE_VERSION||'act3autochess@V3_1';
const d=getVersionData(VERSION);const results=[];
const battlefields=Object.entries(d.stages).filter(([,stage])=>stage.active);
for(const [id,s]of battlefields)for(const field of ['normal','bossL','bossR']){
 const server=buildDeployMap(s,{field}),client=deployMap(s,{field});
 assert.deepEqual([...server],[...client],id+':'+field+' client/server deployment mismatch');
 assert.ok(server.size>0,id+':'+field+' has no deployable cells');
 const variant=stageForKind(s,field==='normal'?'normal':'boss');
 // A tile under an active platform / mound is deployable (ranged only) whatever its legend says: server/match/board.js
 // builds the deploy map that way on purpose (act1autochess_m03's 射击台 sit on tile_floor), so the legend test allows it.
 const deviceAt=(r,c)=>((variant.devices||[]).find(d=>{const p=Array.isArray(d.pos)?d.pos:[d.row,d.col];return p[0]===r&&p[1]===c&&(d.role==='platform'||d.role==='mound')&&(typeof d.active==='boolean'?d.active:!d.hidden);})||null);
 for(const [key]of server){const[r,c]=key.split(',').map(Number),[sr,sc]=fieldTile(field,r,c);const tile=variant.tiles[variant.rows[sr][sc]];assert.ok(['ALL','MELEE','RANGED'].includes(tile.buildable)||deviceAt(sr,sc),id+':'+field+' deployable cell '+key+' is neither legend-deployable nor under a platform');}
}
for(const [id,s]of battlefields)for(const kind of ['normal','unite','boss']){
 const b=new Battle({kind,stageId:id,data:d,players:[],spawns:[],timeLimit:1,autoFinish:false});assert.equal(b.stage.mapVariant,kind);assert.equal(b.grid.tiles.length,399);
 const cells=[];for(let r=b.rect.r0;r<=b.rect.r1;r++)for(let c=b.rect.c0;c<=b.rect.c1;c++){const t=b.grid.tiles[r*21+c];if(['tile_start','tile_telout','tile_end'].includes(t.key))cells.push({r,c,key:t.key});}
 const starts=cells.filter(c=>['tile_start','tile_telout'].includes(c.key)),ends=cells.filter(c=>c.key==='tile_end');assert.ok(starts.length&&ends.length,id+':'+kind+' missing gates');
 for(const start of starts)assert.ok(ends.some(end=>b.grid.findPath(start.r,start.c,end.r,end.c)),id+':'+kind+' blocked path '+JSON.stringify(start));
 for(let i=0;i<5;i++)b.step();results.push({id,kind,starts:starts.length,ends:ends.length});
 const selected=stageForKind(s,kind),areas=areaFor(kind,selected),board=buildBoard(selected,{area:areas});
 assert.ok(board.gates.length>0,id+':'+kind+' missing rendered gates');
 for(const gate of board.gates)assert.ok(areas.some(a=>gate.r>=a.r0&&gate.r<=a.r1&&gate.c>=a.c0&&gate.c<=a.c1),id+':'+kind+' gate from another arena');
}
console.log('checked', VERSION, results.length, 'arena(s)');
const legacy=Object.values(getVersionData('act2autochess').stages)[0];
for(const kind of ['normal','unite','boss'])assert.equal(stageForKind(legacy,kind),legacy);
const sample=Object.values(d.stages)[0];
assert.deepEqual(stageForKind(sample,'hidden').rows,stageForKind(sample,'boss').rows);
assert.deepEqual(stageForKind(stageForKind(sample,'unite'),'normal').rows,stageForKind(sample,'normal').rows);
for(const id of Object.keys(d.config.modes)){const gd=new GameData(d,id);for(let seed=1;seed<=20;seed++)assert.ok(setupMatchWaves(gd,createRng(seed)).stageId.startsWith('act3autochess_'));}
const local=JSON.parse(fs.readFileSync('data/local-assets.json'));const noScene=[];for(const r of results){const scene=d.stages[r.id].sceneByKind[r.kind],g=local.groups['scene/'+scene];
 // a stage whose client art pack was never downloaded (m07 / m08 on this machine: lpack_lart2) has no scene assets; the
 // board / deploy / path checks above still ran for it, the 3D scene falls back to the procedural board at runtime
 if(!g?.scene||!g?.bin){noScene.push(scene);continue;}const doc=JSON.parse(fs.readFileSync(path.join('public',g.scene.path)));assert.ok(doc.chunks.length);const binary=fs.readFileSync(path.join('public',g.bin.path));for(const c of doc.chunks){assert.equal(c.offset%4,0);assert.ok(c.offset+c.verts*36+c.tris*3*(c.index32?4:2)<=binary.length);}for(const mat of Object.values(doc.materials))if(mat.map)assert.ok(local.groups['scene/tex'][mat.map],scene+' missing texture '+mat.map);}
fs.writeFileSync('.cache/third-map-test-results.json',JSON.stringify({variants:results.length,stageSelections:140,passed:true,results,noScene:[...new Set(noScene)]},null,2));console.log('Passed',results.length,'map/phase setups and 140 stage selections');if(noScene.length)console.log('no 3D scene assets for '+[...new Set(noScene)].length+' arena(s) (client art pack not downloaded): '+[...new Set(noScene)].join(' '));
