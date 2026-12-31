// Third-season presentation entries that only the local client's models carry (docs/ASSETS.md, DESIGN §13).
//
// The third-season import brought chess/token/enemy ids whose official Spine models no web dump carries:
//   暴躁铁皮's summon (sktok icons), the two 源石虫般 summon tokens enemy_9025_aclts / enemy_9026_acltm,
//   锈蚀机械 token_10018_robrta_mach and 废料桶 token_10037_mitm_trshrb. The extractor writes their models under
//   public/assets/local/spine/ and the icons under public/assets/enemy/icon/; this tool registers them in the two
//   manifests (data/assets.json spineLocal + data/local-assets.json groups) idempotently, so a re-run changes nothing.
// It never invents animation names: each record lists the clips the client skeleton actually carries (checked against
// the .skel's string table); a missing file is reported and skipped, never guessed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const write = (p, v) => fs.writeFileSync(path.join(root, p), JSON.stringify(v, null, 2) + '\n');
const writeCompact = (p, v) => fs.writeFileSync(path.join(root, p), JSON.stringify(v));

/** PNG width/height from the IHDR chunk. */
function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

const A = read('data/assets.json');
const L = read('data/local-assets.json');
const log = [];
const changed = () => { for (const line of log) console.log(line); };

const SKELETONS = [
  { kind: 'enemy', id: 'enemy_9025_aclts', pma: false,
    anims: { idle: 'Idle', deploy: 'Idle', attack: { begin: null, loop: 'Attack', end: null }, attackDown: null, skill: null,
      die: null, move: { begin: null, loop: 'Move', end: null }, stun: null },
    animations: { Attack: 1, Default: 0, Idle: 1, Move: 1 } },
  { kind: 'enemy', id: 'enemy_9026_acltm', pma: false,
    anims: { idle: 'Idle', deploy: 'Idle', attack: { begin: null, loop: 'Attack', end: null }, attackDown: null,
      skill: { begin: null, loop: 'Skill', end: null, index: 0, idle: null }, die: 'Die', move: { begin: null, loop: 'Move', end: null }, stun: null },
    animations: { Attack: 1, Default: 0, Die: 1, Idle: 1, Move: 1, Skill: 1 } },
  { kind: 'token', id: 'token_10018_robrta_mach', pma: false,
    anims: { idle: 'Idle', deploy: 'Start', attack: null, attackDown: null, skill: null, die: null, move: null, stun: null },
    animations: { Default: 0, Idle: 1, Start: 1 } },
  { kind: 'token', id: 'token_10037_mitm_trshrb', pma: false,
    // the client skeleton carries Idle_1 / Idle_2 (no plain Idle) and a Skill_Begin/Loop/End cycle beside the Stun clips
    anims: { idle: 'Idle_1', deploy: 'Start', attack: { begin: null, loop: 'Attack', end: null }, attackDown: null,
      skill: { begin: 'Skill_Begin', loop: 'Skill_Loop', end: 'Skill_End', index: 0, idle: null }, die: 'Die', move: null,
      stun: { begin: null, loop: 'Stun_1', end: null } },
    animations: { Attack: 1, Default: 0, Die: 1, Idle_1: 1, Idle_2: 1, Skill_Begin: 1, Skill_Loop: 1, Skill_End: 1, Stun_1: 1, Stun_2: 1, Stun_3: 1, Start: 1, Waste: 1 } },
];

for (const s of SKELETONS) {
  const group = `spine/${s.kind}/${s.id}`;
  const dir = path.join(root, 'public/assets/local', group);
  const skel = `${s.id}.skel`, atlas = `${s.id}.atlas`, texture = `${s.id}.png`;
  const required = [skel, atlas, texture].map((n) => path.join(dir, n));
  const missing = required.filter((p) => !fs.existsSync(p));
  if (missing.length) { console.error(`skip ${group}: missing ${missing.map((p) => path.basename(p)).join(', ')}`); continue; }
  // the local-client manifest group: one entry per extracted file (the client resolves spineLocal through it)
  const entries = {};
  for (const name of [skel, atlas]) entries[name] = { path: `/assets/local/${group}/${name}`, kind: 'TextAsset' };
  const size = pngSize(path.join(dir, texture));
  entries[texture] = { path: `/assets/local/${group}/${texture}`, w: size.w, h: size.h, kind: 'Texture2D' };
  if (JSON.stringify(L.groups[group]) !== JSON.stringify(entries)) { L.groups[group] = entries; log.push(`local group ${group}`); }
  // the asset-manifest record (spineLocal beside any existing fields — never replaced)
  const rec = (A[s.kind === 'enemy' ? 'enemies' : 'tokens'][s.id] ??= {});
  const want = { group, skel, atlas, textures: [texture], pma: s.pma, anims: s.anims, animations: s.animations };
  if (JSON.stringify(rec.spineLocal) !== JSON.stringify(want)) { rec.spineLocal = want; log.push(`${s.kind} ${s.id}: spineLocal`); }
}

// enemy icons extracted from the same client bundles (the token rows use them as their picture too)
for (const id of ['enemy_9025_aclts', 'enemy_9026_acltm']) {
  const file = path.join(root, 'public/assets/enemy/icon', `${id}.png`);
  const url = `/assets/enemy/icon/${id}.png`;
  if (!fs.existsSync(file)) { console.error(`skip icon ${id}: no public/assets/enemy/icon/${id}.png`); continue; }
  const rec = (A.enemies[id] ??= {});
  if (rec.icon !== url) { rec.icon = url; log.push(`enemy ${id}: icon`); }
}

// enemy_9036_acweb (蛛网网虫): the client model is not in the extractable set — its official family is the 9035
// spider (its icon already fell back to it), so the manifest aliases the same web Spine explicitly (spineAliasOf).
{
  const rec = (A.enemies.enemy_9036_acweb ??= { icon: '/assets/enemy/icon/enemy_9035_acspider.png', iconFallback: 'enemy_9035_acspider' });
  if (rec.spineAliasOf !== 'enemy_9035_acspider') { rec.spineAliasOf = 'enemy_9035_acspider'; log.push('enemy enemy_9036_acweb: spineAliasOf enemy_9035_acspider'); }
}

// 暴躁铁皮's skill icon (iconId sktok_acrbot_1): the client skill-icon bundle is not extractable here; the operator's
// official skill icon (skchr_acrbot_1.png, already in the manifest tree) is the same skill art and stands in for it.
{
  const src = path.join(root, 'public/assets/skill/skchr_acrbot_1.png');
  const dst = path.join(root, 'public/assets/skill/sktok_acrbot_1.png');
  if (fs.existsSync(src) && !fs.existsSync(dst)) { fs.copyFileSync(src, dst); log.push('public/assets/skill/sktok_acrbot_1.png (copy of skchr_acrbot_1.png)'); }
  if (fs.existsSync(dst)) {
    const url = '/assets/skill/sktok_acrbot_1.png';
    if (A.skills.sktok_acrbot_1 !== url) { A.skills.sktok_acrbot_1 = url; log.push('skills sktok_acrbot_1'); }
  } else console.error('skip skills sktok_acrbot_1: no official icon file');
}

// the manifest's advertised counters must agree with the entries it lists (test/assets.test.js, assets-diy)
{
  const stats = (A.stats ??= {});
  const next = {
    chars: Object.keys(A.chars || {}).length,
    charsWithBack: Object.values(A.chars || {}).filter((c) => c?.spine?.back).length,
    enemies: Object.keys(A.enemies || {}).length,
    enemiesWithSpine: Object.values(A.enemies || {}).filter((e) => e?.spine).length,
    tokens: Object.keys(A.tokens || {}).length,
    tokensWithSpine: Object.values(A.tokens || {}).filter((t) => t?.spine).length,
    skills: Object.keys(A.skills || {}).length,
    ui: Object.keys(A.ui || {}).length,
  };
  let dirty = false;
  for (const [k, v] of Object.entries(next)) if (stats[k] !== v) { stats[k] = v; dirty = true; log.push(`stats.${k} ${v}`); }
  if (dirty) write('data/assets.json', A);
}

const entries = Object.values(L.groups).reduce((n, g) => n + Object.keys(g).length, 0);
if (L.count !== entries) { L.count = entries; log.push(`local count ${entries}`); }
if (log.length) { write('data/assets.json', A); writeCompact('data/local-assets.json', L); }
changed();
console.log(log.length ? `updated ${log.length} entr(y/ies)` : 'already up to date');
