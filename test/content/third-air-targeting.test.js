import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { DataSource } from '../../server/sim/simdata.js';
import { setGameData } from '../../server/sim/content/support/index.js';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { repairAirTargeting } from '../../tools/repair-third-targeting.mjs';

const data = getVersionData('act3autochess@V3_1');
afterEach(() => setGameData(null));

for (const name of ['卡达', '蓝毒', '艾雅法拉', '耶拉']) for (const elite of [false, true]) {
  test(`third-season ${name} elite=${elite} attacks a flying enemy without a ground target`, () => {
    const record = Object.values(data.chess).find(c => c.name === name && !!c.isGolden === elite);
    assert.ok(record, name);
    assert.equal(record.canHitFly, true, 'generated metadata must not override the anti-air profession default');
    const raw = { ...data, enemies: { ...data.enemies,
      anti_air_fixture: enemyRec({ key: 'anti_air_fixture', hp: 1000000, atk: 0, speed: 0, motion: 'FLY' }) } };
    setGameData(raw);
    const h = makeBattle({ data: new DataSource(raw, null),
      units: [{ chessId: record.chessId, uid: 1, row: 10, col: 4 }],
      enemies: [{ key: 'anti_air_fixture', pos: [10, 5] }], autoFinish: false, timeLimit: 20 });
    h.step();
    const unit = h.unit(record.chessId), enemy = h.enemies()[0];
    assert.equal(unit.profile.canHitFly, true);
    const hp = enemy.hp;
    h.run(5);
    assert.ok(enemy.hp < hp, 'the flying target actually takes damage');
    assert.deepEqual(h.b.errors, []);
    checkInvariants(h.b);
  });
}

test('targeting repair preserves explicit ground-only branches, other fields and unknown content, and is idempotent', () => {
  const chess = {
    sniper: { charId: 'sniper', name: 'sniper', canHitFly: false, stats: { atk: 321 } },
    fortress: { charId: 'fortress', canHitFly: false },
    thrower: { charId: 'thrower', canHitFly: false, trait: { desc: '攻击对地面敌人造成伤害' } },
    unknown: { charId: 'custom', canHitFly: false },
  };
  const characters = {
    sniper: { profession: 'SNIPER', subProfessionId: 'fastshot', position: 'RANGED' },
    fortress: { profession: 'TANK', subProfessionId: 'fortress', position: 'MELEE' },
    thrower: { profession: 'SPECIAL', subProfessionId: 'traper', position: 'RANGED' },
  };
  const before = structuredClone(chess);
  assert.equal(repairAirTargeting(chess, characters).length, 1);
  assert.deepEqual(chess, { ...before, sniper: { ...before.sniper, canHitFly: true } });
  assert.deepEqual(repairAirTargeting(chess, characters), []);
});
