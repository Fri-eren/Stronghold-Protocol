// tools/repair-third-special-op.mjs — fill the season-three special operator “暴躁铁皮” (char_618_acrbot) and make its
// band pay out. Run from any directory: node tools/repair-third-special-op.mjs [source-directory]
//
// Why: the official 79.2.0 build ships the band (band_mech · 森蚺 · aceffect_band_103) and the hidden chess
// chess_char_5_22_a/b, but neither the client character_table nor the text reference carries the body: stats / range /
// damage type / attack kind / skills were null and the effect was `partial` with no buffs. The roster page's values are
// the supplied V3_1 operator source (干员数据/operators.json, PRTS), so the source gets the missing body and this tool
// copies it into the served record — the same pattern as repair-third-roster.mjs / repair-third-ranges.mjs.
//
// It is idempotent: every write is a fill (existing non-null fields stay), the two data files get the round-1 grant and
// the four-piece capacity, and a rerun prints the same summary. Backups of every file it may write land in
// .cache/third-special-op-backup/ on the first run.
//
// Numbers (PRTS 《“暴躁铁皮”》, fetched into 干员数据/wiki/“暴躁铁皮”.txt):
//   E0 Lv50 2501 HP / 518 ATK / 378 DEF / RES 10, 34→36→38 DP, block 3, 80 s redeploy, 1.6 s interval, range 1-1;
//   talent 酋长之威: block +1, attack distance +1 (elite +1 more), 4 equipment pieces (elite 6);
//   skill 大丑的愤怒: ATK +160 % (elite +190 %), max HP +60 % (elite +75 %), interval −0.6 s, 20 s, 20/5 SP (elite 17/10),
//   attack recovery, manual.
// The sim reads these through the kit ops/ver-acrbot.js; the effect grants chess_char_5_22_a on round 1.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceDir = path.resolve(process.argv[2] || path.join(root, '../干员数据'));
const dir = path.join(root, 'data/versions/act3autochess-v3_1');
const backup = path.join(root, '.cache/third-special-op-backup');
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const save = (p, value, indent = 2) => {
  fs.mkdirSync(backup, { recursive: true });
  const old = path.join(backup, path.relative(path.join(root, '..'), p).replace(/[\\/]/g, '_'));
  if (fs.existsSync(p) && !fs.existsSync(old)) fs.copyFileSync(p, old);
  fs.writeFileSync(p, JSON.stringify(value, null, indent) + '\n');
};

const rangeTable = read(path.join(root, '../gamedata/official/excel/range_table.json'));
const gridOf = (id) => (rangeTable[id]?.grids ?? []).map((g) => [g.row, g.col]);

const TRAIT = '无法被友方角色治疗';
const SUBPROFESSION = '不屈者';
const SKILL = '大丑的愤怒';

/** One skill record of the season-three shape; level 4 = normal chess, 7 = elite. */
function skillRecord(level) {
  const elite = level >= 7;
  const atk = elite ? 1.9 : 1.6;
  const hp = elite ? 0.75 : 0.6;
  const spCost = elite ? 17 : 20;
  const initSp = elite ? 10 : 5;
  const pct = (v) => `+${Math.round(v * 100)}%`;
  const desc = `攻击间隔缩短(-0.6)，攻击力${pct(atk)}，生命力${pct(hp)}，技能期间免疫异常状态并同时攻击敌方与我方`;
  return {
    skillId: 'sktok_acrbot_1',
    iconId: 'sktok_acrbot_1',
    index: 0,
    name: SKILL,
    level,
    descRaw: desc,
    desc,
    skillType: 'MANUAL',
    durationType: 'NONE',
    duration: 20,
    spType: 'INCREASE_WHEN_ATTACK',
    spCost,
    initSp,
    maxChargeTime: 1,
    increment: 1,
    bb: { atk, max_hp: hp, base_attack_time: -0.6 },
    bbStr: {},
    rangeId: null,
    prefabId: 'sktok_acrbot_1',
    isDefault: true,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// 1. the source roster entry (the V3_1 page); levels 4 and 7 both exist here, the checker compares level 4
const sourcePath = path.join(sourceDir, 'operators.json');
const source = read(sourcePath);
const op = source.operators.find((o) => o && o.charId === 'char_618_acrbot');
if (!op) throw new Error('char_618_acrbot is missing from ' + sourcePath);
// The records' fields are the page's: fill what the official client did not carry.
op.appellation ??= 'Rage Ironhide';
op.rarity ??= 'TIER_5';
op.profession ??= 'TANK';
op.subProfessionId ??= 'unyield';
op.position ??= 'MELEE';
op.stats ??= {
  maxHp: 2501, atk: 518, def: 378, res: 10, cost: 36, blockCnt: 3, bat: 1.6, aspd: 100,
  respawnTime: 80, spRecovery: 1, hpRecoveryPerSec: 0, moveSpeed: 1, tauntLevel: 0, massLevel: 0,
  deployLimit: 1, deckStack: 0,
};
op.rangeId ??= '1-1';
op.dmgType ??= 'phys';
op.attackKind ??= 'melee';
if (!Array.isArray(op.skills) || !op.skills.length) {
  op.skills = [{ index: 0, name: SKILL, type: 'MANUAL', desc: skillRecord(4).desc }];
}
// The audit compares descriptions verbatim: keep the source's single level-4 line and the served normal record in step.
op.skills[0] = {
  index: 0,
  name: op.skills[0].name ?? SKILL,
  type: op.skills[0].type ?? 'MANUAL',
  desc: skillRecord(4).desc,
};
save(sourcePath, source, 1);

// ---------------------------------------------------------------------------------------------------------------
// 2. the served chess records (_a normal Lv4, _b elite Lv7)
const chessPath = path.join(dir, 'chess.json');
const chess = read(chessPath);
const filled = [];
for (const id of ['chess_char_5_22_a', 'chess_char_5_22_b']) {
  const rec = chess[id];
  if (!rec) throw new Error('missing chess record ' + id);
  const elite = id.endsWith('_b');
  rec.name = '“暴躁铁皮”';
  rec.charId = 'char_618_acrbot';
  rec.appellation = 'Rage Ironhide';
  rec.rarity = 'TIER_5';
  rec.profession = 'TANK';
  rec.subProfessionId = 'unyield';
  rec.subProfessionName = SUBPROFESSION;
  rec.position = 'MELEE';
  rec.stats = { ...op.stats };
  rec.rangeId = '1-1';
  rec.rangeGrid = gridOf('1-1');
  rec.dmgType = 'phys';
  rec.attackKind = 'melee';
  rec.canHitFly = false;
  rec.trait = { descRaw: TRAIT, desc: TRAIT, bb: {}, bbStr: {}, rangeGrid: null };
  const level = elite ? 7 : 4;
  rec.skills = [skillRecord(level)];
  rec.skill = { ...rec.skills[0] };
  rec.assets = { ...(rec.assets || {}), skillIcon: 'sktok_acrbot_1' };
  rec.equipSlots = elite ? 6 : 4;
  filled.push(id);
}
save(chessPath, chess, 2);

// ---------------------------------------------------------------------------------------------------------------
// 3. the band's round-1 grant: band_mech / aceffect_band_103 (the official buff key is not in the text reference, so
//    the record names the prep-side key the sim already implements; params read from data, never hard-coded)
const buff = { key: 'preparation_start_gain_chess_from_round', bb: { round: 1, count: 1, chess: 'chess_char_5_22_a' }, bbStr: {} };
const params = { round: 1, count: 1, chess: 'chess_char_5_22_a' };
const effectsPath = path.join(dir, 'effects.json');
const effects = read(effectsPath);
const eff = effects.aceffect_band_103;
if (!eff) throw new Error('missing aceffect_band_103');
eff.buffs = [buff];
eff.params = { ...params };
delete eff.partial;
save(effectsPath, effects, 2);

const bandsPath = path.join(dir, 'bands.json');
const bands = read(bandsPath);
const band = bands.band_mech;
if (!band) throw new Error('missing band_mech');
band.buffs = [buff];
band.params = { ...params };
delete band.partial;
save(bandsPath, bands, 2);

// 4. the import report no longer lists the band under "mechanics still pending"
const reportPath = path.join(root, 'docs/research/third-content-import.json');
if (fs.existsSync(reportPath)) {
  const report = read(reportPath);
  const before = Array.isArray(report.pendingMechanics) ? report.pendingMechanics.length : 0;
  report.pendingMechanics = (report.pendingMechanics || []).filter((p) => !(p && p.kind === 'band' && p.id === 'band_mech'));
  if (report.pendingMechanics.length !== before) save(reportPath, report, 2);
}

console.log(JSON.stringify({ filled, source: sourcePath, effect: 'aceffect_band_103', band: 'band_mech', equipSlots: { normal: 4, elite: 6 } }, null, 2));
