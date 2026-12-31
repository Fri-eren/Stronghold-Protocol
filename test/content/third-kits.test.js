// Third-season kit resolution (docs/SIM.md §7.2): another official version gives some chess ids to other operators, so
// a chess id must never run the tier kit written for the operator the default data puts in that slot. content/index.js
// battleVersionData reads the version from the BATTLE's own data (DataSource .raw.config), not from the process-wide
// gameData() singleton, so a tool or a test that injects a version's data without server/data.js setData() resolves
// exactly like a version match host (server/match/host/entry.js installs that data process-wide before Match).
//
// The invariant below is the fix: a resolved official kit is written for the record's own charId (KIT_CHAR_IDS, the
// operator named on the first line of each kit file), otherwise the record gets no kit and runs the generic one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { DataSource } from '../../server/sim/simdata.js';
import { kitOf, officialKitKey } from '../../server/sim/content/index.js';
import { KITS, KIT_CHAR_IDS } from '../../server/sim/content/kits/index.js';
import { makeBattle } from '../helpers/battleHarness.js';

const raw = getVersionData('act3autochess@V3_1');
const source = new DataSource(raw, null);
// what content/index.js battleVersionData reads from a battle's DataSource
const versionData = source.raw.config ? source.raw : null;
const keyOf = (fn) => Object.keys(KITS).find((k) => KITS[k] === fn) ?? null;
const operators = Object.keys(raw.chess)
  .filter((id) => /_a$/.test(id))
  .map((id) => [id, source.getChess(id)])
  .filter(([, def]) => def && typeof def.charId === 'string' && def.charId.startsWith('char_'));

test('the third-season build never resolves a tier kit written for another operator', () => {
  assert.ok(operators.length > 100, `expected the third-season roster, got ${operators.length}`);
  let resolved = 0;
  for (const [id, def] of operators) {
    const key = officialKitKey(def, versionData);
    if (key == null) continue; // no hand-written kit: the generic kit, as for a new operator
    resolved++;
    assert.equal(KIT_CHAR_IDS[key] ?? def.charId, def.charId, `${id} (${def.charId}) must not run ${key}`);
    assert.equal(keyOf(kitOf(def, KITS, versionData)), key, `${id}: kitOf and officialKitKey agree`);
  }
  assert.ok(resolved >= 90, `expected most third-season operators to keep a hand-written kit, got ${resolved}`);
});

test('a re-numbered chess id takes its own operator\'s kit (哈洛德, not 洛洛\'s funnel kit)', () => {
  const def = source.getChess('chess_char_2_10_a');
  assert.equal(def.charId, 'char_4114_harold');
  assert.equal(officialKitKey(def, versionData), 'chess_char_2_05_a');
  assert.equal(KIT_CHAR_IDS.chess_char_2_05_a, 'char_4114_harold');
});

test('without the battle data the lookup keeps the by-id kit of the default data (unchanged)', () => {
  const def = source.getChess('chess_char_2_10_a');
  assert.equal(officialKitKey(def), 'chess_char_2_10_a', 'the by-id path of the default data is unchanged');
});

test('a third-season battle installs the operator\'s own kit without a handler error', () => {
  const h = makeBattle({ data: source, units: [
    { chessId: 'chess_char_2_10_a', row: 10, col: 4 }, // 哈洛德 MEDIC — 洛洛's funnel kit before the fix
    { chessId: 'chess_char_1_02_a', row: 11, col: 4 }, // 艾丝黛尔 WARRIOR — 角峰's TANK kit before the fix
  ], timeLimit: 20, autoFinish: false });
  try {
    h.run(10);
    const harold = h.unit('chess_char_2_10_a');
    assert.ok(harold, 'the operator is on the field');
    assert.equal(harold.kit && typeof harold.kit, 'object', 'a kit was installed');
    const own = officialKitKey(harold.def, versionData);
    assert.equal(own, 'chess_char_2_05_a');
    assert.equal(harold.mem?.rockDrone, undefined, 'no funnel-kit drone on a MEDIC');
    assert.deepEqual(h.battle.errors ?? [], []);
    h.invariants();
  } finally { h.battle.dispose?.(); }
});