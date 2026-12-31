
// test/content/op_tocka.test.js — 冻河 (char_4244_tocka, 6★ 辅助·游击手 supportiveranger) 自选 kit. PRTS 分支信息 for 游击手
// reads 可对空, so her form is on the air profile and her normal attack reaches flying enemies (data/backups.json had
// canHitFly false: user report 2026-11-05 "冻河在官方数据里是有对空的"). Fielded the production way: a DIY slot + its pick.
// Run: node --test test/content/op_tocka.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const load = (f) => JSON.parse(readFileSync(new URL('../../data/' + f + '.json', import.meta.url), 'utf8'));
const BACKUPS = load('backups');
const TOCKA = 'char_4244_tocka';
const SLOT = { 5: 'chess_char_5_diy1_a', 6: 'chess_char_6_diy1_a' };
const FORMS_ALL = [[5, false], [6, false], [5, true], [6, true]];
const label = (f) => 'T' + f[0] + ' ' + (f[1] ? 'elite' : 'normal');

function field({ tier = 5, elite = false, skill = 0, row = 10, col = 5 } = {}) {
  const h = makeBattle({ autoFinish: false, captureNoisy: true, hooks: ['damaged'], flags: { startOpCooldown: 0, dpPerSec: 0, dpMax: 999 },
    defs: { enemies: { fly: enemyRec({ key: 'fly', hp: 1e9, atk: 0, speed: 0, motion: 'FLY' }) } },
    units: [{ uid: 1, diy: { slot: SLOT[tier], charId: TOCKA, skillIndex: skill, uniEquipId: null }, elite, row, col }] });
  h.step();
  return { h, u: h.unit(1) };
}

test('data: every 冻河 form carries the air profile (游击手 可对空)', () => {
  for (const [key, f] of Object.entries(BACKUPS.units[TOCKA].forms)) {
    assert.deepEqual([f.attackKind, f.dmgType, f.canHitFly], ['ranged', 'arts', true], key);
  }
});

test('冻河 in every 自选 form: her normal attack hits a flying enemy in range', () => {
  for (const f of FORMS_ALL) {
    const { h, u } = field({ tier: f[0], elite: f[1], skill: 0 });
    assert.deepEqual([u.def.charId, u.profile.attack, u.profile.dmgType, u.profile.canHitFly], [TOCKA, 'ranged', 'arts', true], label(f));
    // keep her skills from firing so the hit is the plain normal attack
    u.skill.sp = 0; u.skill.charges = 0;
    h.b.addBuff(u, { key: 'test:noSp', flags: { noSp: true } });
    const e = h.spawn('fly', { pos: [10, 7] });
    h.run(3);
    const hits = h.hooksOf('damaged').filter((c) => c.source === u && c.target === e);
    assert.ok(hits.length > 0, label(f) + ': the normal attack reaches the flyer');
    checkInvariants(h.b);
    assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0]));
  }
});
