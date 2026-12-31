import assert from 'node:assert/strict';
import {getVersionData} from '../server/data.js';
import {GameData} from '../server/match/gamedata.js';
import {bossPoolHp} from '../server/match/finalAssault.js';
import {offeredDifficulties,fallbackDifficulty} from '../public/js/versions.js';
import {validateC2S} from '../shared/protocol.js';
const d=getVersionData('act3autochess@V3_1'),levels=offeredDifficulties(d.config,'solo');
assert.equal(levels.length,20);assert.equal(fallbackDifficulty(levels,'FUNNY'),'1');
for(let n=1;n<=20;n++){
 const difficulty=String(n),id='mode_single_'+n,gd=new GameData(d,id),m=d.config.modes[id];
 assert.ok(levels.includes(difficulty));assert.equal(validateC2S({t:'room.create',mode:'solo',difficulty,version:'act3autochess@V3_1'}),null);
 assert.equal(gd.difficulty,difficulty);assert.equal(m.protocolLevel,n);assert.equal(m.bossRound,14);assert.equal(gd.hiddenRound,n>=5?15:null);
 const initialAtk=n<=8?.7:.8,initialHp=n<=8?.75:.8;
 for(const [round,entry]of Object.entries(m.enemyScale)){
  assert.ok(Math.abs(gd.enemyScale(Number(round)).atkMul-initialAtk*1.11**entry.kAtk)<1e-8,'source attack multiplier');
  assert.ok(Math.abs(gd.enemyScale(Number(round)).hpMul-initialHp*1.2**entry.kHp)<1e-8,'source HP multiplier');
  assert.equal(entry.speed,1,'no movement effect without a trigger');
 }
 for(const r of Object.values(m.rounds)){if(r.template)assert.ok(d.waves[r.template],r.template);for(const t of Object.values(r.bossTemplates||{}))assert.ok(d.waves[t],t);}
 for(const [boss]of gd.bossWeights())assert.equal(bossPoolHp(gd,boss,1),gd.bossPoolHp(boss,1));
 for(const id of ['boss_1','boss_12','boss_13','boss_17'])assert.ok(d.bosses[id].bloodPointByMode[m.modeId]>0);
}
assert.equal(d.config.modes.mode_single_13.certificationRate,145);assert.equal(d.config.modes.mode_single_20.simulationStrength,19);assert.ok(!d.config.modes.mode_single_21);
assert.deepEqual(offeredDifficulties(getVersionData('act2autochess@V2_1').config,'solo'),['FUNNY','NORMAL','HARD']);
assert.ok(validateC2S({t:'room.create',mode:'solo',difficulty:'21',version:'act3autochess@V3_1'}));
console.log(JSON.stringify({passed:true,levels:20,checks:['protocol validation','mode identity','round references','boss HP','earlier season unchanged']}));
