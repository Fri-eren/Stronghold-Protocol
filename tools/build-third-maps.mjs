// Decode authoritative client map cells and adapt its three field prefabs to the engine's board coordinates.
import { TERRAIN_BY_TILEKEY } from '../shared/terrain.js';
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),levels=path.resolve(process.argv.slice(2).find((arg) => !arg.startsWith('--'))||path.join(root,'../gamedata/client/levels'));
const repairBossPreview = process.argv.includes('--boss-preview');
const dir=path.join(root,'data/versions/act3autochess-v3_1'),read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
function decode(id){const b=fs.readFileSync(path.join(levels,'level_'+id+'.bin'));const field=(t,n)=>{const v=t-b.readInt32LE(t),size=b.readUInt16LE(v);if(4+n*2>=size)return 0;const o=b.readUInt16LE(v+4+n*2);return o?t+o:0;};const obj=p=>p+b.readUInt32LE(p),num=(t,n)=>field(t,n)?b.readInt32LE(field(t,n)):0;const str=p=>{const t=obj(p),n=b.readUInt32LE(t);return b.toString('utf8',t+4,t+4+n);};const r=128+b.readUInt32LE(128),md=obj(field(r,5)),dim=obj(field(md,0)),rows=num(dim,0),cols=num(dim,1),tv=obj(field(md,1));if(rows<1||rows>128||cols<1||cols>128||b.readUInt32LE(tv)!==rows*cols)throw Error('Invalid native map dimensions '+id);const tiles=[];for(let i=0;i<rows*cols;i++){const t=obj(tv+4+i*4),key=str(field(t,0));if(!key.startsWith('tile_'))throw Error('Invalid native tile');const pass=num(t,3),build=num(t,2);const bb={};const bp=field(t,5);if(bp){const bv=obj(bp);for(let j=0;j<b.readUInt32LE(bv);j++){const entry=obj(bv+4+j*4),vp=field(entry,1);bb[str(field(entry,0))]=vp?Number(b.readFloatLE(vp).toFixed(6)):0;}}tiles.push({special:TERRAIN_BY_TILEKEY[key]||null,bb,tileKey:key,height:num(t,1)?'HIGH':'LOW',buildable:['NONE','MELEE','RANGED','ALL'][build]||'NONE',passable:pass===3?'ALL':pass===2?'FLY_ONLY':pass===1?'GROUND_ONLY':'NONE',groundPassable:!!(pass&1),flyPassable:!!(pass&2)});}return {rows,cols,tiles,at:(r,c)=>tiles[r*cols+c]};}
/** The boss prefab authors the preview beyond the deployment field, in its own grid. */
function bossPreviewConfig(boss, glyph) {
  const cells = [];
  for (let r = 7; r < boss.rows; r++) {
    for (let c = 0; c < boss.cols; c++) {
      const { tileKey } = boss.at(r, c);
      if (tileKey === 'tile_floor' || tileKey === 'tile_start') cells.push([r, c]);
    }
  }
  if (!cells.length) throw new Error('Boss prefab has no preview tiles');
  const r0 = Math.min(...cells.map(([r]) => r)), r1 = Math.max(...cells.map(([r]) => r));
  const c0 = Math.min(...cells.map(([, c]) => c)), c1 = Math.max(...cells.map(([, c]) => c));
  const bossPreviewRows = [];
  for (let r = r0; r <= r1; r++) {
    let row = '';
    for (let c = c0; c <= c1; c++) row += glyph(boss.at(r, c));
    bossPreviewRows.push(row);
  }
  return { boss_enemy_place_rect: `((${r0},${c0}),(${r1},${c1}))`, bossPreviewRows };
}

if (repairBossPreview) {
  for (const dir of ['act3autochess-v3_1', 'act3autochess-v3_1_1']) {
    const file = path.join(root, 'data/versions', dir, 'stages.json');
    const stages = read(file);
    for (const stage of Object.values(stages)) {
      if (!stage.sceneByKind?.boss) continue;
      const tileKeys = new Map(Object.entries(stage.tiles).map(([key, tile]) => [JSON.stringify(tile), key]));
      const glyph = (tile) => {
        const json = JSON.stringify(tile);
        if (tileKeys.has(json)) return tileKeys.get(json);
        let code = 256;
        while (stage.tiles[String.fromCharCode(code)]) code++;
        const key = String.fromCharCode(code);
        stage.tiles[key] = tile;
        tileKeys.set(json, key);
        return key;
      };
      Object.assign(stage.config, bossPreviewConfig(decode(stage.sceneByKind.boss), glyph));
    }
    const spacing = fs.readFileSync(file, 'utf8').startsWith('{\n  "') ? 2 : 0;
    fs.writeFileSync(file, JSON.stringify(stages, null, spacing) + '\n');
  }
  console.log('Restored native boss preview grids for both third-season versions');
  process.exit(0);
}

// the client stageDatasDict extract lives beside this version's profile, not in its data directory (which holds only the
// 15 built files and tuning.json): data/versions/<slug>/ is the build output, tools/versions/<slug>/ the build input
const old=read(path.join(dir,'stages.json')),config=read(path.join(dir,'config.json')),registry=read(path.join(root,'tools/versions/act3autochess-v3_1/stages.season3.json'));
const backup=path.join(root,'.cache/third-maps-backup');fs.mkdirSync(backup,{recursive:true});for(const name of ['stages','config']){const target=path.join(backup,name+'.json');if(!fs.existsSync(target))fs.copyFileSync(path.join(dir,name+'.json'),target);}
const stages={},report={source:'official client level binaries and field prefabs',maps:[],modes:{}};
for(const number of [1,2,3,4,5,6,9,10,11,12]){
 const id=`act3autochess_m${String(number).padStart(2,'0')}`,parts=[1,2,3].map(v=>decode(id+'_sub_0'+v)),main=decode(id);
 const [normal,unite,boss]=parts,legend={'#':{tileKey:'tile_forbidden',height:'HIGH',buildable:'NONE',passable:'NONE',groundPassable:false,flyPassable:false}},codes=new Map();
 const glyph=t=>{const key=JSON.stringify(t);if(!codes.has(key)){const c=String.fromCharCode(256+codes.size);codes.set(key,c);legend[c]=t;}return codes.get(key);};
 const base=Array.from({length:19},()=>Array(21).fill('#'));
 const put=(src,r,c,rr,cc)=>{const t=src.at(r,c);if(t&&rr>=0&&rr<19&&cc>=0&&cc<21)base[rr][cc]=glyph(t);};
 for(let r=0;r<7;r++)for(let c=0;c<21;c++)put(boss,r,c,r,c);
 for(let r=0;r<normal.rows;r++)for(let c=0;c<Math.min(11,normal.cols);c++)put(normal,r,c,r+7,c);
 for(let r=1;r<unite.rows;r++)for(let c=11;c<21;c++)put(unite,r,c,r+8,c);
 
 const bossGrid=base.map((r,i)=>i<7?[...r]:Array(21).fill('#'));
 const uniteGrid=base.map(r=>[...r]);
 // Each prefab is a separate arena. Do not retain another arena's gates in
 // the active grid: the renderer also draws gates beyond the camera area.
 for(let r=0;r<7;r++){base[r].fill('#');uniteGrid[r].fill('#');}
 for(let r=8;r<14;r++)for(let c=11;c<21;c++)base[r][c]='#';
 for(let r=1;r<=5;r++)for(let c=12;c<=18;c++)put(normal,r,c,r+7,c);
 const normalRows=base.map(r=>r.join(''));
 for(let r=1;r<unite.rows;r++)for(let c=0;c<unite.cols;c++){const t=unite.at(r,c);if(r+8<19)uniteGrid[r+8][c]=glyph(t);}
 for(let r=14;r<19;r++)uniteGrid[r].fill('#');
 const sceneByKind={normal:id+'_sub_01',unite:id+'_sub_02',boss:id+'_sub_03'};
 // only the modes this build defines (the client's stageDatasDict also names mode_training_2…4, whose mode rows were never imported)
 stages[id]={id,name:old[id]?.name||`战场#${String(number).padStart(2,'0')}`,weight:old[id]?.weight||50,active:true,modes:(registry[id].modes||[]).filter(m=>config.modes[m]),size:[19,21],rows:normalRows,tiles:legend,rowsByKind:{normal:normalRows,unite:uniteGrid.map(r=>r.join('')),boss:bossGrid.map(r=>r.join(''))},sceneByKind,devices:[],mapChars:[],special:{},runes:[],globalBuffs:[],options:{characterLimit:8,moveMultiplier:.5},sourceLayout:{rows:main.rows,cols:main.cols,variants:parts.map(p=>({rows:p.rows,cols:p.cols}))},config:{enemy_place_rect:'((8,12),(12,18))',previewPlacement:'right',...bossPreviewConfig(boss,glyph)},partial:false};
 report.maps.push({id,sourceSize:[main.rows,main.cols],runtimeSize:[19,21],sceneByKind});
}
// devices / mapChars / special are not authored here: the three arena prefabs carry them in their predefines — run
// tools/repair-third-devices.mjs after this tool to (re)write devicesByKind / mapCharsByKind / special and the boss
// wave-template devices (idempotent; it restores everything this rebuild resets to []).
for(const [id,mode]of Object.entries(config.modes)){
 const sourceId=registry[Object.keys(registry)[0]].modes.includes(id)?id:id.includes('multi')?'mode_multi_normal':id.includes('hard')?'mode_single_20':'mode_single_5';
 mode.stages=Object.keys(stages).filter(s=>registry[s].modes.includes(sourceId));if(id.startsWith('mode_training'))mode.stages=mode.stages.slice(0,1);
 if(!mode.stages.length)throw Error('Empty third-season map pool '+id);report.modes[id]={sourceMode:sourceId,stages:mode.stages};
}
fs.writeFileSync(path.join(dir,'stages.json'),JSON.stringify(stages,null,2)+'\n');fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify(config,null,2)+'\n');fs.writeFileSync(path.join(root,'docs/research/third-map-references.json'),JSON.stringify(report,null,2)+'\n');console.log({maps:report.maps.length,variants:report.maps.length*3,modes:Object.keys(report.modes).length});
