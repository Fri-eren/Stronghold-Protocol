// Regression: the third-season import filled only the elite records' talents (tools/repair-third-talents.mjs now
// rebuilds them from the official character table). A normal (E1/E2) record must carry the talents its status unlocks;
// only the four operators whose single talent unlocks at 精英2 have none on their E1 record.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';

const data = getVersionData('act3autochess@V3_1');
/** Their only talent unlocks at PHASE_2, so an 精英1 record legitimately has none (official character_table). */
const E2_ONLY = new Set(['char_193_frostl', 'char_195_glassb', 'char_333_sidero', 'char_183_skgoat']);

test('third-season normal records carry their talents', () => {
  let checked = 0;
  for (const rec of Object.values(data.chess)) {
    if (!rec || rec.isDiy || rec.isGolden || rec.visible === false || !rec.charId) continue;
    checked++;
    if (E2_ONLY.has(rec.charId)) continue;
    assert.ok((rec.talents || []).length > 0, rec.chessId + ' ' + rec.name + ' has no talents');
  }
  assert.ok(checked > 100, 'checked ' + checked + ' normal records');
});
