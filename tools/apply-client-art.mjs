// Publish staged client UI and verified model repairs. Extraction never writes to the official installation.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {parseSkel} from './assets/skel.mjs';import {atlasInfo} from './assets/atlas.mjs';import {resolveRoles} from './assets/anim-roles.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
const backup=path.join(root,'.cache/client-art-backup');fs.mkdirSync(backup,{recursive:true});
function protect(file){const dest=path.join(backup,path.relative(root,file));if(fs.existsSync(file)&&!fs.existsSync(dest)){fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(file,dest);}}
const manifestFile=path.join(root,'data/assets.json'),localFile=path.join(root,'data/local-assets.json');protect(manifestFile);protect(localFile);
const manifest=read('data/assets.json'),local=read('data/local-assets.json');
const reportPath=path.join(root,'docs/research/client-art-supplement.json');
const previous=fs.existsSync(reportPath)?JSON.parse(fs.readFileSync(reportPath,'utf8')):{};
const report={client:'E:/Hypergryph Launcher/games/Arknights Game',addedUiFiles:previous.addedUiFiles||0,registeredUiEntries:previous.registeredUiEntries||0,repairedModels:previous.repairedModels||[],repairedFiles:previous.repairedFiles||0};
const staged=read('.cache/client-ui-stage.json');
for(const [group,entries]of Object.entries(staged.groups))for(const[name,rec]of Object.entries(entries)){
 const rel=rec.path.replace('/assets/local/','');const from=path.join(root,'.cache/client-ui-stage',rel),to=path.join(root,'public',rec.path);
 if(!fs.existsSync(to)){fs.mkdirSync(path.dirname(to),{recursive:true});fs.copyFileSync(from,to);report.addedUiFiles++;}
 const records=local.groups[group]??={};if(!records[name]){records[name]=rec;report.registeredUiEntries++;}
 const key='autochess/'+name;if(!manifest.ui[key])manifest.ui[key]=rec.path;
}
for(const job of read('.cache/client-model-repairs.json')){
 const src=path.join(root,'.cache/client-model-repair-stage',job.id,job.face);const atlas=atlasInfo(fs.readFileSync(path.join(src,job.id+'.atlas'),'utf8'));
 const sk=parseSkel(fs.readFileSync(path.join(src,job.id+'.skel')),atlas.regions);
 if(sk.missingRegions?.length||!sk.animations.length)throw Error('Invalid staged model '+job.id);
 const model=manifest.chars[job.id]?.spine?.[job.face];if(!model?.skel)throw Error('Missing model destination');
 const dest=path.dirname(path.join(root,'public',model.skel.split(/[?#]/)[0]));
 if(path.basename(model.skel)!==job.id+'.skel')throw Error('Unexpected model name');
 for(const file of job.files){const target=path.join(dest,file);if(fs.existsSync(target)&&fs.readFileSync(target).equals(fs.readFileSync(path.join(src,file))))continue;protect(target);fs.copyFileSync(path.join(src,file),target);report.repairedFiles++;}
 Object.assign(model,{pma:atlas.hasPma,anims:resolveRoles(sk.animations,{skillIndices:[0,1,2],durations:sk.durations}),animations:sk.durations,events:sk.events,hits:sk.hits,bounds:sk.bounds});
 if(!report.repairedModels.includes(job.id+':'+job.face))report.repairedModels.push(job.id+':'+job.face);
}
local.count=Object.values(local.groups).reduce((n,g)=>n+Object.keys(g).length,0);
fs.writeFileSync(localFile,JSON.stringify(local));fs.writeFileSync(manifestFile,JSON.stringify(manifest,null,2)+'\n');
fs.writeFileSync(path.join(root,'docs/research/client-art-supplement.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({...report,repairedModels:report.repairedModels.length},null,2));
