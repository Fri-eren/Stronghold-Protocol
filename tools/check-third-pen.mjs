import assert from 'node:assert/strict';import fs from 'node:fs';
import {layoutPen,penZones,withBossPreviewTiles} from '../public/js/render/pen.js';
import {restView} from '../public/js/render/app/view.js';
import {presetCamera} from '../public/js/render/projection.js';
import {stageForKind} from '../shared/stageVariant.js';
const stages=JSON.parse(fs.readFileSync('data/versions/act3autochess-v3_1/stages.json'));let checked=0;
for(const s of Object.values(stages).filter((stage)=>stage.config?.previewPlacement==='right')){
 const {rect}=penZones(s);assert.deepEqual(rect,{r0:8,r1:12,c0:12,c1:18});
 const list=[{enemyKey:'test_lower',count:35,gate:'lower'},{enemyKey:'test_upper',count:35,gate:'upper'}];
 const result=layoutPen(list,{stage:s});assert.ok(result.figures.length);
 for(const f of result.figures)assert.ok(f.row>=rect.r0&&f.row<=rect.r1&&f.col>=rect.c0&&f.col<=rect.c1);
 assert.deepEqual(layoutPen(list,{stage:s}),result);
 const prep=restView('prep',s);assert.ok(prep.area.some(a=>a.c0===12&&a.r0===8));
 assert.ok(!restView('normal',s).pen);
 const camera=presetCamera('pen',{width:1280,height:720},{config:s.config});assert.ok(camera);
 for(const f of result.figures){const p=camera.project(f.x,f.y);assert.ok(p.x>0&&p.x<1280&&p.y>0&&p.y<720,`${s.id}: preview model stays in view`);}
 const bossStage=withBossPreviewTiles(stageForKind(s,'bossPen'));
 assert.equal(bossStage.sceneId,s.sceneByKind.boss);
 const bossRect={r0:7,r1:11,c0:7,c1:13};
 assert.deepEqual(penZones(bossStage).rect,bossRect);
 assert.deepEqual(penZones(bossStage).zones.map(z=>z.anchor),[[8,7],[11,7]]);
 assert.deepEqual(restView('bossPen',bossStage).area.slice(1),[bossRect]);
 assert.equal(restView('bossPrep',bossStage).pen,true);
 assert.equal(restView('boss',bossStage).pen,false);
 const bossCamera=presetCamera('bossPen',{width:1280,height:720},{config:s.config});
 const bossFigures=layoutPen(list,{stage:bossStage}).figures;
 assert.ok(bossFigures.length);
 for(const f of bossFigures){
  assert.ok(f.row>=bossRect.r0&&f.row<=bossRect.r1&&f.col>=bossRect.c0&&f.col<=bossRect.c1,s.id);
  const p=bossCamera.project(f.x,f.y);
  assert.ok(p.x>0&&p.x<1280&&p.y>0&&p.y<720,`${s.id}: boss preview model stays in view`);
 }
 checked++;
}
assert.ok(checked>0);
const legacy=JSON.parse(fs.readFileSync('data/stages.json'));const old=Object.values(legacy)[0];assert.equal(penZones(old).rect.r0,14);
console.log({passed:true,thirdMaps:checked,legacyPreviewUnchanged:true});
