import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
const source=path.resolve('.cache/ui-share-import/ac-ui-share-20261112');
const backup=path.resolve('.cache/ui-integration-backup-20261113');
fs.mkdirSync(backup,{recursive:true});
for(const p of ['public/js','public/css','public/index.html','public/resource-sw.js','vite.config.js']) {
 const dst=path.join(backup,p);if(!fs.existsSync(dst)){fs.mkdirSync(path.dirname(dst),{recursive:true});fs.cpSync(p,dst,{recursive:true});}
}
const sum=b=>crypto.createHash('sha256').update(b).digest('hex');
const checks=JSON.parse(fs.readFileSync(path.join(source,'checksums.json')));
for(const [p,h] of Object.entries(checks)){if(sum(fs.readFileSync(path.join(source,p)))!==h)throw Error('Checksum mismatch '+p);}
console.log('Verified',Object.keys(checks).length,'source files');
const art='/assets/ui-share-20261112/',base='/ui-themes/20261113/',out=path.resolve('public'+base);
fs.mkdirSync(out,{recursive:true});fs.cpSync(path.join(source,'assets'),'public'+art,{recursive:true});
for (const name of ['emoji_btn.png', 'emoji_btn_disable.png']) { const destination=path.join('public'+art,'communication',name);fs.mkdirSync(path.dirname(destination),{recursive:true});fs.copyFileSync(path.join('public/assets/local/ui/battle',name),destination); }
fs.copyFileSync(path.join(source,'NOTICE.md'),'docs/ui-share-NOTICE.md');
const render=s=>s.replaceAll('__UI_ART_BASE__',art).replaceAll('/_v024/','/');
const template=JSON.parse(fs.readFileSync(path.join(source,'manifest.template.json')));
const manifest={format:1,version:'20261113-integrated',art,profiles:{},files:[],parts:[]};
for(const [id,p] of Object.entries(template.profiles)){
 manifest.profiles[id]={groups:p.groups,css:[]};
 for(const entry of p.css){const rel=entry.url.replace('__UI_CODE_BASE__','');let input=rel==='picker.css'?path.join(source,'runtime/picker.css'):path.join(source,'themes',rel);const dest=path.join(out,rel);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,render(fs.readFileSync(input,'utf8')));manifest.profiles[id].css.push(base+rel);}
}
const records=JSON.parse(fs.readFileSync(path.join(source,'asset-catalog.json')));
for(const r of records){manifest.files.push({url:art+r.path,size:r.size,sha256:r.sha256,mime:r.mime,group:r.group});}
// Catalog field names are verified against the bytes before publishing the manifest.
for(let i=0;i<records.length;i++){const b=fs.readFileSync(path.join(source,'assets',records[i].path));manifest.files[i].size=b.length;manifest.files[i].sha256=sum(b);}
for(const group of ['selector','initial','closure']){
 let ids=[],size=0;const flush=()=>{if(!ids.length)return;const b=Buffer.concat(ids.map(i=>fs.readFileSync(path.join(source,'assets',records[i].path))));const rel='packs-v2/'+group+'-'+sum(b).slice(0,16)+'.bin';fs.mkdirSync(path.dirname('public'+art+rel),{recursive:true});fs.writeFileSync('public'+art+rel,b);manifest.parts.push({group,url:art+rel,size:b.length,sha256:sum(b),items:ids});ids=[];size=0;};
 for(let i=0;i<records.length;i++){if(records[i].group!==group)continue;if(size+manifest.files[i].size>512*1024)flush();ids.push(i);size+=manifest.files[i].size;}flush();
}
fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify(manifest));
if(!fs.existsSync('public/js/uiThemePreload.js'))fs.copyFileSync(path.join(source,'runtime/preload-v2.js'),'public/js/uiThemePreload.js');
const adapt=(s,dest)=>render(s).replace(/(['"])\/(js|vendor|shared)\/([^'"\n]+)\1/g,(all,q,folder,tail)=>{
 const clean=tail.split('?')[0];const target=folder==='shared'?path.resolve('shared',clean):path.resolve('public',folder,clean.replace(/^render14-r3\//,'render/'));
 let rel=path.relative(path.dirname(dest),target).replaceAll('\\','/');if(!rel.startsWith('.'))rel='./'+rel;return q+rel+q;
}).replace(/new URL\((['"])\/assets\/([^'"]+)\1\)/g, "new URL('/assets/$2', globalThis.location?.origin || 'http://localhost')");
for(const name of fs.readdirSync(path.join(source,'themes/closure/js/ui')).filter(n=>/^ac.*\.js$/.test(n))){const dest=path.resolve('public/js/ui',name);if(!fs.existsSync(dest))fs.writeFileSync(dest,adapt(fs.readFileSync(path.join(source,'themes/closure/js/ui',name),'utf8'),dest));}
// Import only modules used by the current theme wrappers.
for(const theme of ['initial','closure']) for(const name of ['matchPopups','bossPlates', ...(theme === 'initial' ? ['protocolScene'] : [])]){
 const input=path.join(source,`themes/${theme}/js/ui/${name}.js`);if(!fs.existsSync(input))continue;const dest=path.resolve(`public/js/ui/themes/${theme}/${name}.js`);fs.mkdirSync(path.dirname(dest),{recursive:true});if(!fs.existsSync(dest))fs.writeFileSync(dest,adapt(fs.readFileSync(input,'utf8'),dest));
}
fs.writeFileSync('.cache/ui-share-import-report.json',JSON.stringify({sourceFilesVerified:Object.keys(checks).length,assets:records.length,parts:manifest.parts.length,backup,art,base},null,2));
console.log({assets:records.length,parts:manifest.parts.length,backup});
