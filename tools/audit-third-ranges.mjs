// Audit every season-three attack range against the client tables and the PRTS source.
// The rule: a chess record's range is character_table[charId].phases[status.phase].rangeId, and its rangeGrid is
// range_table[rangeId].grids. The supplied source (干员数据/operators.json) carries the same rule for the 143-operator
// roster; the one operator the client lacks (~“暴躁铁皮”) falls back to its PRTS page.
// Usage: node tools/audit-third-ranges.mjs [source-directory]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceDir = path.resolve(process.argv[2] || path.join(root, '../干员数据'));
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const chess = read(path.join(root, 'data/versions/act3autochess-v3_1/chess.json'));
const source = read(path.join(sourceDir, 'operators.json'));
const characters = read(path.join(root, '../gamedata/official/excel/character_table.json'));
const ranges = read(path.join(root, '../gamedata/official/excel/range_table.json'));
if (source.meta?.season !== 'act3autochess@V3_1' || !Array.isArray(source.operators)) throw Error('Expected a third-season V3_1 operator dataset');
/** Range grid [[dRow,dCol]…] of a range_table id (facing right), or null. */
const rangeGrid = (id) => ((ranges[id]?.grids) || []).map((g) => [g.row, g.col]);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Elite-phase range ids of a PRTS 干员页 「==攻击范围==」 block: [E0, E1, E2]; null when the page or section is missing. */
function wikiRanges(name) {
  const file = path.join(sourceDir, 'wiki', name + '.txt');
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, 'utf8');
  const start = text.indexOf('==攻击范围==');
  if (start < 0) return null;
  const block = text.slice(start, text.indexOf('}}', start));
  const pick = (key) => block.match(new RegExp('\\|' + key + '=([^\\n|}]+)'))?.[1]?.trim() ?? null;
  const ids = [pick('精英0范围'), pick('精英1范围'), pick('精英2范围')];
  return ids.some(Boolean) ? ids : null;
}
const nameByChessId = new Map();
for (const o of source.operators) { nameByChessId.set(o.chessId, o.name); if (o.goldenChessId) nameByChessId.set(o.goldenChessId, o.name); }
/** The elite-phase range ids the client gives a character, or the PRTS ones when the client lacks it. */
function phases(entry, name) {
  const character = characters[entry.charId];
  return character ? character.phases.map((p) => p.rangeId) : wikiRanges(name);
}
const pickPhase = (ids, phase) => ids?.[Math.min(phase ?? 0, ids.length - 1)] ?? null;
const report = { season: source.meta.season, source: '干员数据/operators.json', sourceMeta: source.meta, chess: { entries: 0, checked: 0, ok: 0, skipped: [] }, operators: { count: source.operators.length, checked: 0, ok: 0 }, wiki: { checked: 0, agree: 0, mismatches: [], missing: [] }, mismatches: [], gaps: [] };
for (const [id, c] of Object.entries(chess)) {
  report.chess.entries++;
  if (!c.charId) continue; // DIY slots resolve from the player's preset at runtime
  const name = characters[c.charId]?.name ?? nameByChessId.get(id) ?? null;
  const ids = phases(c, name);
  const expected = pickPhase(ids, c.status?.phase);
  if (!expected) { report.chess.skipped.push({ chessId: id, charId: c.charId, reason: 'no elite-phase range in the client or PRTS' }); continue; }
  report.chess.checked++;
  if (c.rangeId !== expected) report.mismatches.push({ chessId: id, name, field: 'rangeId', phase: c.status?.phase, expected, actual: c.rangeId });
  if (!same(c.rangeGrid, rangeGrid(expected))) report.mismatches.push({ chessId: id, name, field: 'rangeGrid', phase: c.status?.phase, expected: rangeGrid(expected).length, actual: c.rangeGrid?.length ?? null });
  if (c.rangeId === expected && same(c.rangeGrid, rangeGrid(expected))) report.chess.ok++;
}
for (const o of source.operators) {
  const ids = phases(o, o.name);
  const expected = pickPhase(ids, o.status?.phase);
  if (!expected) { report.gaps.push({ name: o.name, charId: o.charId, field: 'rangeId' }); continue; }
  report.operators.checked++;
  const wiki = wikiRanges(o.name);
  if (wiki) {
    report.wiki.checked++;
    const clientIds = characters[o.charId]?.phases.map((p) => p.rangeId) ?? null;
    if (clientIds && same(clientIds.slice(0, 3), wiki.slice(0, 3))) report.wiki.agree++;
    else if (!clientIds) report.wiki.missing.push({ name: o.name, reason: 'operator absent from character_table; PRTS is the source' });
    else report.wiki.mismatches.push({ name: o.name, client: clientIds, wiki });
  }
  if (o.rangeId !== expected) report.mismatches.push({ name: o.name, charId: o.charId, field: 'rangeId', phase: o.status?.phase, expected, actual: o.rangeId });
  if (!same(o.rangeGrid, rangeGrid(expected))) report.mismatches.push({ name: o.name, charId: o.charId, field: 'rangeGrid', phase: o.status?.phase, expected: rangeGrid(expected).length, actual: o.rangeGrid?.length ?? null });
  const expectedPhases = Object.fromEntries(ids.map((rid, i) => ['E' + i, rid]));
  if (o.phaseRanges && !same(o.phaseRanges, expectedPhases)) report.mismatches.push({ name: o.name, charId: o.charId, field: 'phaseRanges', expected: expectedPhases, actual: o.phaseRanges });
  if (o.rangeId === expected && same(o.rangeGrid, rangeGrid(expected))) report.operators.ok++;
}
const target = path.join(root, 'docs/research/third-range-audit.json');
fs.writeFileSync(target, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ chess: report.chess, operators: report.operators, wiki: { checked: report.wiki.checked, agree: report.wiki.agree, mismatches: report.wiki.mismatches.length, missing: report.wiki.missing.length }, mismatches: report.mismatches.length, gaps: report.gaps.length, report: target }, null, 2));
if (report.mismatches.length) process.exitCode = 1;
