import assert from 'node:assert/strict';import WebSocket from 'ws';import puppeteer from 'puppeteer-core';
const base=process.env.MODE_START_URL||'http://127.0.0.1:3000';
const ws=new WebSocket(base.replace(/^http/,'ws')+'/ws');let browser,rid=0,pending=new Map(),messages=[];
ws.on('message',data=>{const m=JSON.parse(data);messages.push(m);if(pending.has(m.rid)){const done=pending.get(m.rid);pending.delete(m.rid);done(m);}});
function send(t,extra={}){return new Promise((resolve,reject)=>{const id=++rid;pending.set(id,resolve);ws.send(JSON.stringify({t,rid:id,...extra}));setTimeout(()=>{if(pending.delete(id))reject(Error('Timed out: '+t));},10000).unref();});}
async function until(predicate){const end=Date.now()+12000;while(Date.now()<end){const value=predicate();if(value)return value;await new Promise(r=>setTimeout(r,50));}throw Error('Expected match phase was not reached');}
try{
 await new Promise((r,j)=>{ws.once('open',r);ws.once('error',j);});
 const welcome=await send('hello',{name:'规程开局检查'}),version=welcome.versions.find(v=>v.id==='act3autochess@V3_1');assert.ok(version);
 browser=await puppeteer.launch({executablePath:process.env.BOSS_CHECK_BROWSER,headless:true,args:['--no-sandbox']});
 const page=await browser.newPage();await page.goto(base,{waitUntil:'domcontentloaded'});
 const verified=await page.evaluate(async({cs,id})=>{const{loadVersionSet}=await import('/js/content.js');const set=await loadVersionSet(cs,id);return{version:set.version,mode20:set.values.get('config').modes.mode_single_20.protocolLevel};},{cs:version.cs,id:version.id});
 assert.equal(verified.mode20,20);
 const results=[];
 for(const level of ['1','13','20']){
  messages=[];assert.equal((await send('room.create',{mode:'solo',difficulty:level,version:version.id})).t,'ok');
  assert.equal((await send('room.contentReady',{cs:version.cs,ok:true})).t,'ok');
  assert.equal((await send('room.start')).t,'ok');
  const frame=await until(()=>messages.find(m=>m.t==='m.public'&&m.phase==='INFO_CHECK'));
  assert.equal(frame.modeId,'mode_single_'+level);
  assert.equal((await send('g.infoReady')).t,'ok');
  const draft=await until(()=>messages.find(m=>m.t==='m.public'&&m.phase==='BAND_DRAFT'));
  assert.equal(draft.modeId,'mode_single_'+level);
  results.push({level,phase:draft.phase,modeId:draft.modeId});
  assert.equal((await send('room.leave')).t,'ok');
 }
 console.log(JSON.stringify({passed:true,browserDataVerified:verified,starts:results}));
}finally{ws.terminate();await browser?.close();}
