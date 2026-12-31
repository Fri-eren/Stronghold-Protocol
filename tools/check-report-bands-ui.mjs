/* global document -- Used inside Puppeteer page callbacks. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import puppeteer from 'puppeteer-core';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const browser=await puppeteer.launch({executablePath:process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--edge-skip-compat-layer-relaunch']});
const errors=[],failed=[];
try {
  const page=await browser.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400 && r.url().includes('/assets/'))failed.push(r.url());});
  await page.setViewport({width:1590,height:900,deviceScaleFactor:1});
  await page.goto(process.env.REPORT_CHECK_URL || 'http://localhost:3017',{waitUntil:'networkidle0'});
  await page.evaluate(async()=>{
    const {data}=await import('/js/data.js');
    await Promise.all(['bonds','bands','bosses','factions','enemies','chess','assets','items','local'].map(name=>data.load(name)));
    const values={};
    for(const name of ['bonds','bands','bosses','factions','enemies','chess','items'])values[name]=await(await fetch('/data/versions/act3autochess-v3_1/'+name+'.json')).json();
    data.setContent({id:'report-bands-check-third',values});
    const {render,h}=await import('/vendor/preact.module.js');
    const {SweepReport}=await import('/js/screens/sweep.js');
    const mount=document.createElement('div');document.body.append(mount);render(h(SweepReport,{onClose:()=>{}}),mount);
  });
  await page.waitForSelector('.sw-tab');
  await page.click('.sw-tabs button:nth-child(2)');
  await page.waitForSelector('.sw-sec[data-category="bond"]');
  assert.equal(await page.$$eval('[data-category="general"] .sw-tile',nodes=>nodes.length),44);
  assert.equal(await page.$$eval('[data-category="bond"] .sw-tile',nodes=>nodes.length),17);
  const names=await page.$$eval('[data-category="bond"] .sw-tile',nodes=>nodes.map(n=>n.title));
  for(const name of names){
    await page.evaluate(name=>[...document.querySelectorAll('[data-category="bond"] .sw-tile')].find(n=>n.title===name).click(),name);
    await page.waitForFunction(name=>document.querySelector('.sw-hero__name')?.textContent===name,{},name);
  }
  await page.click('[data-category="bond"] button[title="克莱门莎"]');
  await page.waitForFunction(()=>document.querySelector('.sw-hero__name')?.textContent==='克莱门莎');
  assert.equal(await page.$eval('.sw-left .sw-pill b',node=>node.textContent),'26');
  const text=await page.$eval('.sw-left',node=>node.innerText);
  assert.ok(text.includes('崇高牺牲'));assert.ok(text.includes('阿戈尔'));
  await page.evaluate(()=>{
    const right=document.querySelector('.sw-right'),section=document.querySelector('[data-category="bond"]');
    right.scrollTop+=section.getBoundingClientRect().top-200;
  });
  await new Promise(resolve=>setTimeout(resolve,700));
  const missing=await page.$$eval('[data-category="bond"] .sw-face img',nodes=>nodes.filter(n=>!n.complete || !n.naturalWidth).map(n=>n.src));
  assert.deepEqual(missing,[]);assert.deepEqual(errors,[]);assert.deepEqual(failed,[]);
  await page.screenshot({path:'report-bond-strategies-preview.png'});
  const result={passed:true,general:44,bond:17,clicked:names,errors,failed};
  fs.writeFileSync('docs/research/report-band-groups-check.json',JSON.stringify(result,null,2)+'\n');
  console.log(result);
}finally{await browser.close();}
