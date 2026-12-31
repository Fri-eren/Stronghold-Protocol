/* global PIXI, document, window -- Used inside Puppeteer page callbacks. */
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const base=process.env.BOSS_CHECK_URL||'http://127.0.0.1:3019';
const browser=await puppeteer.launch({executablePath:process.env.BOSS_CHECK_BROWSER||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--no-sandbox','--disable-crash-reporter','--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage(),errors=[],failed=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400&&/\/assets\//.test(r.url()))failed.push(r.url());});
  await page.setViewport({width:1550,height:850});
  await page.setRequestInterception(true);
  page.on('request',r=>{
    if(r.url()===base+'/'){
      const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'');
      r.respond({status:200,contentType:'text/html',body:html});
    }else r.continue();
  });
  await page.goto(base+'/',{waitUntil:'domcontentloaded'});
  await page.addScriptTag({url:base+'/vendor/pixi.min.js'});
  await page.addScriptTag({url:base+'/vendor/pixi-spine.js'});
  const loaded=await page.evaluate(async()=>{
    const {data}=await import('/js/data.js');
    const names=['bonds','bands','bosses','factions','enemies','chess','items'];
    const values=Object.fromEntries(await Promise.all(names.map(async n=>[n,await(await fetch('/data/versions/act3autochess-v3_1/'+n+'.json')).json()])));
    values.assets=await(await fetch('/data/assets.json')).json();
    data.setContent({id:'third-boss-browser-check',values});
    const {h,render}=await import('/vendor/preact.module.js');
    const {SweepReport}=await import('/js/screens/sweep.js');
    document.body.innerHTML='<div id="check"></div>';
    render(h(SweepReport,{onClose(){}}),document.getElementById('check'));
    const {loadSpineData}=await import('/js/assets.js');
    const models=[];
    const app=new PIXI.Application({width:1200,height:400,backgroundColor:0x202a2c,preserveDrawingBuffer:true});
    for(const [i,key]of ['enemy_9035_acspider','enemy_9037_aceel','enemy_2124_dyjsfg'].entries()){
      const entry=values.assets.enemies[key],skeleton=await loadSpineData(entry.spine);
      const actor=new PIXI.spine.Spine(skeleton);actor.state.setAnimation(0,entry.spine.anims.idle,true);
      actor.update(.1);const bounds=actor.getLocalBounds();actor.scale.set(Math.min(340/bounds.width,320/bounds.height));
      actor.position.set(200+i*400,350);app.stage.addChild(actor);
      models.push({key,animations:skeleton.animations.length});
    }
    // Hidden Core leaders: their own assets entries (boss_15 has a separate skeleton, boss_16 shares the base spine).
    const hiddenApp=new PIXI.Application({width:1000,height:460,backgroundColor:0x202a2c,preserveDrawingBuffer:true});
    for(const [i,key]of ['enemy_9035_acspider_2','enemy_9037_aceel_2'].entries()){
      const entry=values.assets.enemies[key];
      const skeleton=await loadSpineData(entry.spine);
      const actor=new PIXI.spine.Spine(skeleton);actor.state.setAnimation(0,entry.spine.anims.idle,true);
      actor.update(.1);const bounds=actor.getLocalBounds();actor.scale.set(Math.min(360/bounds.width,360/bounds.height));
      actor.position.set(250+i*500,430);hiddenApp.stage.addChild(actor);
      hiddenApp.render();
      models.push({key,animations:skeleton.animations.length,hidden:true});
    }
    app.render();window.bossPreview=app;window.hiddenPreview=hiddenApp;
    return models;
  });
  await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent.includes('敌方资料')));
  await page.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes('敌方资料')).click());
  for(const name of ['假想敌：茧','假想敌：鳍','矩兽']){
    await page.waitForSelector('button[title="'+name+'"]');
    await page.click('button[title="'+name+'"]');
    await page.waitForFunction(name=>document.querySelector('.sw-detail')?.textContent.includes(name),{},name);
  }
  await page.screenshot({path:fileURLToPath(new URL('../docs/research/third-boss-preview.png',import.meta.url)),fullPage:true});
  await page.evaluate(()=>{document.body.innerHTML='';document.body.style.cssText='display:flex;align-items:center;justify-content:center;background:#202a2c';document.body.appendChild(window.bossPreview.view);});
  await page.screenshot({path:fileURLToPath(new URL('../docs/research/third-boss-models.png',import.meta.url))});
  await page.evaluate(()=>{document.body.innerHTML='';document.body.style.cssText='display:flex;align-items:center;justify-content:center;background:#202a2c';document.body.appendChild(window.hiddenPreview.view);});
  await page.screenshot({path:fileURLToPath(new URL('../docs/research/third-hidden-models.png',import.meta.url))});
  assert.deepEqual(errors,[]);assert.deepEqual(failed,[]);
  console.log(JSON.stringify({passed:true,models:loaded,errors,failedRequests:failed}));
}finally{await browser.close();}





