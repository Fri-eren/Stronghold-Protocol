/* global document, innerWidth -- Used inside Puppeteer page callbacks. */
// Exercise the real loadout overlay with the third-season data in an isolated browser.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import puppeteer from 'puppeteer-core';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const browser=await puppeteer.launch({
  executablePath:process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless:true,args:['--enable-unsafe-swiftshader','--edge-skip-compat-layer-relaunch'],
});
const errors=[],failed=[];
try {
  const page=await browser.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  page.on('response',response=>{if(response.status()>=400 && response.url().includes('/assets/'))failed.push(response.url());});
  await page.setViewport({width:1590,height:900,deviceScaleFactor:1});
  await page.goto(process.env.LOADOUT_CHECK_URL || 'http://localhost:3017',{waitUntil:'networkidle0'});
  await page.evaluate(async()=>{
    const {openLoadout}=await import('/js/ui/loadoutSync.js');openLoadout();
  });
  await page.waitForSelector('.lo-op');
  assert.equal(await page.$('[data-testid="loadout-quick"]'),null);
  assert.equal(await page.$('.lo-qseg'),null);
  await page.click('.lo-group-switch button[title="按盟约"]');
  await page.waitForSelector('.lo-tmark--bond');
  assert.ok(await page.$$eval('.lo-tgroup--bond',nodes=>nodes.length>0));
  await page.click('.lo-group-switch button[title="按等阶"]');
  await page.evaluate(async()=>{
    const {data}=await import('/js/data.js'),values={};
    for(const name of ['chess','bonds','garrisons','backups','effects','config'])
      values[name]=await(await fetch('/data/versions/act3autochess-v3_1/'+name+'.json')).json();
    data.setContent({id:'loadout-ui-check-third',values});
  });
  await page.click('.lo-group-switch button[title="按盟约"]');
  await page.waitForSelector('.lo-tmark--bond');
  assert.equal(await page.$$eval('.lo-tgroup--bond',nodes=>nodes.length),10);
  for(const id of ['yanShip','egirShip']){
    await page.click(`[data-filter-bond="${id}"]`);
    await page.waitForFunction(id=>document.querySelector('.lo-tgroup')?.dataset.bond===id,{},id);
    assert.equal(await page.$$eval('.lo-tgroup',nodes=>nodes.length),1);
    assert.equal(await page.evaluate(async id=>{
      const {data}=await import('/js/data.js');
      return [...document.querySelectorAll('.lo-op')].every(node=>data.lookup('chess',node.dataset.chess).bonds.includes(id));
    },id),true);
    assert.ok((await page.$eval('.lo-tmark--bond img',node=>node.src)).includes(id));
  }
  await page.click('[data-filter-bond="yanShip"]');
  await new Promise(resolve=>setTimeout(resolve,600));
  await page.screenshot({path:'loadout-bond-preview.png'});
  await page.click('[data-filter-bond="egirShip"]');
  await page.click('[data-chess="chess_char_1_03_a"] .lo-op__pick');
  await page.waitForSelector('.lo-client-detail');
  await new Promise(resolve=>setTimeout(resolve,600));
  assert.ok((await page.$eval('.lo-client-detail',node=>node.innerText)).includes('幽灵鲨'));
  assert.ok(await page.$('.lo-client-detail .rgrid'));
  await page.screenshot({path:'loadout-detail-preview.png'});
  const elite=await page.$eval('.lo-client-detail .dstats',node=>node.innerText);
  await page.click('.lo-client-detail .dpromotion button:first-child');
  const normal=await page.$eval('.lo-client-detail .dstats',node=>node.innerText);
  assert.notEqual(normal,elite,'The preview must follow the selected form');
  await page.click('.lo-client-detail .ddetail-tabs button:nth-child(2)');
  await page.waitForSelector('.lo-client-detail .lo-skill');
  const chosen=await page.$eval('.lo-client-detail .lo-skill[aria-checked="false"]',node=>node.dataset.skill);
  await page.click('.lo-client-detail .lo-skill[aria-checked="false"]');
  assert.equal(await page.$eval('.lo-client-detail .lo-skill[aria-checked="true"]',node=>node.dataset.skill),chosen);
  const saved=await page.evaluate(async()=>{
    const {loadoutStore}=await import('/js/ui/loadoutSync.js');return loadoutStore.get().entries.chess_char_1_03_a?.skill;
  });
  assert.equal(saved,Number(chosen));
  await page.click('.lo-client-detail .ddetail-tabs button:nth-child(3)');
  await page.waitForSelector('.lo-client-kit');
  assert.ok((await page.$eval('.lo-client-kit',node=>node.innerText)).includes('强攻手'));
  await page.screenshot({path:'.cache/loadout-branch-preview.png'});
  await page.click('.lo-drawer__close');
  await page.click('.lo-group-switch button[title="按等阶"]');
  await new Promise(resolve=>setTimeout(resolve,700));
  await page.screenshot({path:'loadout-official-tier-preview.png'});
  await page.click('[data-filter-tier="3"]');
  assert.equal(await page.$$eval('.lo-tgroup',nodes=>nodes.every(node=>node.dataset.tier==='3')),true);
  await page.click('.lo-group-rail__toggle');
  assert.equal(await page.$('.lo-group-rail__items'),null);
  assert.ok(await page.$eval('.lo-group-rail__toggle',node=>node.innerText.includes('3阶')));
  await new Promise(resolve=>setTimeout(resolve,700));
  assert.ok(await page.$eval('.lo-op',node=>node.getBoundingClientRect().height>0));
  await page.screenshot({path:'loadout-official-controls-preview.png'});
  await page.click('.lo-group-rail__toggle');
  await page.setViewport({width:667,height:375,deviceScaleFactor:1});
  await page.screenshot({path:'.cache/loadout-mobile-preview.png'});
  assert.equal(await page.$eval('.lo-group-switch',node=>node.getBoundingClientRect().right<=innerWidth),true);
  assert.deepEqual(errors,[]);assert.deepEqual(failed,[]);
  const result={passed:true,bondGroups:10,checks:['no quick-configuration controls','bond filtering and changing markers','loadout detail and range','normal/elite stats','editable skill persistence','branch tab','tier filtering','official collapsed display selector','rail collapse','mobile controls'],errors,failed};
  fs.writeFileSync('docs/research/loadout-ui-check.json',JSON.stringify(result,null,2)+'\n');
  console.log(result);
} finally {await browser.close();}


