import assert from 'node:assert/strict';
import fs from 'node:fs';
import {getVersionData} from '../server/data.js';
import {Battle} from '../server/sim/Battle.js';
import {install} from '../server/sim/content/bosses.js';
import {stayRoute} from '../server/sim/content/enemies/helpers.js';
import {GameData} from '../server/match/gamedata.js';
const d=getVersionData('act3autochess@V3_1');
const ids=['boss_12','boss_13','boss_17'],hiddenIds=['boss_15','boss_16'];
const assets=JSON.parse(fs.readFileSync(new URL('../data/assets.json',import.meta.url)));
for(const id of ids){
  const boss=d.bosses[id];assert.ok(boss&&!boss.hidden);
  for(const [modeId,entry]of Object.entries(boss.templates)){
    if (!d.config.modes[modeId]) continue; // replaced by numbered protocol levels in season 3
    const gd=new GameData(d,modeId),w=d.waves[entry.template];
    assert.ok(gd.bossPoolHp(id,1)>0);assert.ok(gd.bossWeights().some(([key,weight])=>key===id&&weight>0));
    assert.equal(d.config.modes[modeId].rounds[entry.round].bossTemplates[id],w.id);
    assert.equal(w.spawns.filter(s=>s.tag==='boss').length,1);
    for(const s of w.spawns){assert.ok(d.enemies[s.key],s.key);assert.ok(w.routes[s.routeIndex]);}
    for(const r of [...w.routes,...w.extraRoutes])for(const p of [r.start,r.end,...r.checkpoints])assert.ok(p.every(Number.isFinite));
  }
  const entry=assets.enemies[boss.enemyKey];
  for(const url of [entry.icon,entry.spine.skel,entry.spine.atlas,...entry.spine.textures])assert.ok(fs.existsSync(new URL('../public'+url,import.meta.url)),url);
}
const dummy={...d.chess.chess_char_1_01_a,chessId:'test',baseId:'test',charId:'test',name:'test',garrisonIds:[],bonds:[],skills:[],skill:null,stats:{maxHp:100000,atk:0,def:0,res:0,cost:0,blockCnt:3,bat:2,aspd:100,respawnTime:999,spRecovery:0}};
const raw={...d,chess:{test:dummy}};
const stage={id:'test',rows:Array(19).fill('.'.repeat(21)),tiles:{'.':{height:'LOW',buildable:'ALL',passable:'ALL',groundPassable:true,flyPassable:true}},devices:[]};
function field(options={}){
  const players=['a','b'].map((playerId,i)=>({playerId,coords:'field',units:Array.from({length:4},(_,n)=>({chessId:'test',row:2+n,col:3+i*12,uid:n}))}));
  const b=new Battle({seed:17,kind:'boss',autoFinish:false,content:'none',data:raw,stage,players,flags:{dpInit:99,dpMax:99},...options});
  install(b);b.start();assert.equal(b.allies().length,8);return b;
}
function advance(b,seconds){const end=b.time+seconds;while(b.time<end)b.step();assert.equal(b.errorCount,0,JSON.stringify(b.errors));}
function spawn(b,key,x=8,y=3){return b.spawnEnemy(key,{pos:[y,x],route:stayRoute({x,y}),tag:'boss'});}
{
  const b=field(),e=spawn(b,'enemy_9035_acspider');
  b.allies().forEach((u,i)=>{u.hp=90000+i*1000;});
  advance(b,.1);
  assert.equal(b.allies().filter(u=>u.hp<90000+b.allies().indexOf(u)*1000).length,6,'three targets per field');
  e.hp=e.s.maxHp*.74;advance(b,.1);assert.ok(e.findBuff('boss:cocoonDisguise'));
  advance(b,18);
  const webs=b.aliveEnemies().filter(u=>u.defId==='enemy_9036_acweb');assert.equal(webs.length,4);
  const web=webs[0],target=web.mem.boundTarget;
  assert.ok(target.s.flags.noBlock&&target.s.flags.disarm&&target.s.flags.silence);
  const hp=web.hp;advance(b,1.1);assert.ok(web.hp<hp,'web decays');
  b.kill(web,null);assert.ok(!target.findBuff('boss:cocoonBind'),'destroying web releases target');
  advance(b,26);assert.ok(webs.every(u=>!u.alive),'webs expire by HP loss');
}
{
  const b=field(),e=spawn(b,'enemy_9037_aceel');
  assert.ok(e.findBuff('boss:finShield'));
  const hp=e.hp;e.hp=hp;
  const n=b.dealDamage({source:b.allies()[0],target:e,amount:1000,type:'arts'});assert.ok(Math.abs(n-420)<1e-6,'40% guard after 30 RES');
  e.blockedBy=b.allies()[0];advance(b,.05);assert.ok(!e.findBuff('boss:finShield'));
  const target=b.allies()[0],before=target.hp;
  b.forceAttack(e,[target]);assert.equal(before-target.hp,1125,'shield empowers the next attack by 1.5');
  const otherTarget=b.allies()[1],beforeNormal=otherTarget.hp;b.forceAttack(e,[otherTarget]);assert.equal(beforeNormal-otherTarget.hp,750,'empowerment is consumed');
  e.blockedBy=null;advance(b,.05);assert.ok(e.findBuff('boss:finShield'));
  e.x=3;e.y=3;advance(b,30);
  assert.ok(b.drainEvents().some(ev=>ev[0]==='fx'&&ev[4]?.kind==='finDischarge'),'discharge fires');
}
{
  const b=field(),e=spawn(b,'enemy_2124_dyjsfg',4,3),u=b.allies()[1];
  assert.equal(b.resistOf(e),.8);
  b.applyStatus(e,'cold',{duration:10});assert.ok(Math.abs(e.findBuff('cold').duration-2)<1e-6);
  e.moving=true;let amount=b.dealDamage({source:u,target:e,amount:1000,type:'arts'});assert.ok(Math.abs(amount-90)<1e-6);
  e.moving=false;amount=b.dealDamage({source:u,target:e,amount:1000,type:'arts'});assert.ok(Math.abs(amount-585)<1e-6);
  const weight=e.blockWeight;e.hp=e.s.maxHp*.49;advance(b,.1);assert.equal(e.blockWeight,weight+1);assert.equal(e.s.atk,2250);
  const hp=u.hp;advance(b,3);assert.ok(u.hp<hp,'trample damages nearby units');
  const blockedHp=u.hp;e.blockedBy=u;b.emit('blocked',{enemy:e,blocker:u});
  assert.equal(blockedHp-u.hp,4500,'new block causes the high-damage pulse');
  const escort=b.spawnEnemy('enemy_1005_yokai',{pos:[3,4],route:stayRoute(e)});
  b.addBuff(u,{key:'test:stealth',flags:{stealth:true}});const before=u.hp;
  b.kill(e,null);assert.ok(!escort.alive);assert.ok(u.hp<before,'exit hits stealth');
  assert.equal(b.errorCount,0,JSON.stringify(b.errors));
}
{
  const b=field(),e=spawn(b,'enemy_2124_dyjsfg');
  const u=b.allies()[0],hp=u.hp;
  b.leak(e);assert.ok(u.hp<hp,'leaving through the goal also triggers the exit attack');
}
// Hidden Core leaders: own boss records and h08 levels, picked by the hidden round's pool.
for(const id of hiddenIds){
  const boss=d.bosses[id];assert.ok(boss&&boss.hidden,id);
  const gd=new GameData(d,'mode_multi_normal');
  assert.ok(gd.bossWeights(true).some(([key,weight])=>key===id&&weight>0),'hidden pool '+id);
  assert.ok(gd.bossPoolHp(id,1)>0,'hidden hp '+id);
  const hr=d.config.modes.mode_multi_normal.hiddenRound;
  assert.equal(d.config.modes.mode_multi_normal.rounds[hr].bossTemplates[id],boss.templates.mode_multi_normal.template);
  const w=d.waves[boss.templates.mode_multi_normal.template];
  assert.ok(w,'hidden wave '+id);
  assert.equal(w.spawns.filter(s=>s.tag==='boss').length,1);
  assert.equal(w.spawns.find(s=>s.tag==='boss').key,boss.enemyKey);
  for(const sp of w.spawns){assert.ok(d.enemies[sp.key],sp.key);assert.ok(w.routes[sp.routeIndex]);}
  const entry=assets.enemies[boss.enemyKey];
  for(const url of [entry.icon,entry.spine.skel,entry.spine.atlas,...entry.spine.textures])assert.ok(fs.existsSync(new URL('../public'+url,import.meta.url)),url);
}
{
  // boss_15 茧 (hidden): 80 % disguise dodge, poison on attacks, AcidRain over every field.
  const b=field(),e=spawn(b,'enemy_9035_acspider_2');
  advance(b,.1);e.hp=e.s.maxHp*.74;advance(b,.1);
  assert.ok(e.findBuff('boss:cocoonDisguise'),'hidden disguise');
  advance(b,30);
  const u=b.allies()[0];
  assert.ok(u.findBuff('boss:cocoonAcidRain'),'acid rain');
  assert.ok(u.s.aspd<100,'acid rain slows attack speed');
  const hp=u.hp;advance(b,2);assert.ok(u.hp<hp,'acid rain ticks true damage');
  assert.ok(b.allies().some(x=>x.findBuff('boss:cocoonPoison'))||b.allies()[0].hp<b.allies()[0].s.maxHp,'poison');
}
{
  // boss_16 鳍 (hidden): shield, chain jumps, consecutive-target charge, thunderstorm.
  const b=field(),e=spawn(b,'enemy_9037_aceel_2');
  assert.ok(e.findBuff('boss:finShield'),'hidden shield');
  e.blockedBy=null;advance(b,.05);
  const before=b.allies().map(u=>u.hp);
  b.forceAttack(e,[b.allies()[0]]);
  const hit=b.allies().filter((u,i)=>u.hp<before[i]).length;
  assert.ok(hit>=2,'chain jumps to another ally');
  advance(b,31);
  assert.ok(b.allies().some(u=>u.hp<u.s.maxHp),'thunderstorm hit the field');
}
// Exercise every native wave for one minute, including summons and mirrored arenas.
for(const id of [...ids,...hiddenIds])for(const solo of [true,false]){
  const boss=d.bosses[id],w=d.waves[boss.templates[solo?'mode_single_normal':'mode_multi_normal'].template];
  const b=field({routes:w.routes,spawns:w.spawns,enemyOverrides:w.overrides,waveTemplate:w.id});
  advance(b,65);
}
console.log(JSON.stringify({passed:true,leaders:5,visible:3,hidden:2,nativeWaves:10,checks:['mode pools','hidden pool','asset files','multi-target attacks','disguise','binding release and decay','shield','discharge','status resistance','damage reduction','overload','trample','exit','hidden acid rain poison','hidden chain and thunderstorm','native-wave simulation']}));



