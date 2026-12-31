import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { makeMatch } from './harness.js';
import { snapshotMatch, restoreMatch } from '../../server/match/snapshot.js';
import { createRngFromState } from '../../server/sim/rng.js';
import { generateDraft } from '../../server/match/choices.js';
import { normalizePersonalChoice } from '../../public/js/ui/gameLogic/draft.js';

const data = getVersionData('act3autochess@V3_1');
function setup(t, options = {}) {
  const h = makeMatch({ data, humans: 2, fake: true, seed: 17, ...options }).start();
  t.after(() => h.m.dispose());
  return { h, m: h.m, ps: h.m.order[0] };
}

test('followers and dice draw from the same 35 strategy IDs, including passive commands', t => {
  const { m, ps } = setup(t);
  const pools = [];
  t.mock.method(m.rngMeta, 'shuffle', ids => { pools.push([...ids]); return ids; });
  ps.bandId = 'band_random'; m.round = 4; m.phase = 'PREP';
  ps.offerRoundCommand();
  const expectedNames = [
    '阿米娅', '大帝', '卡莱莎', '伊奥莱塔·罗素', '百炼嘉维尔', '天空盒', '风丸', '妮芙', '夕', '大嘴莫布',
    '华法琳', '桑葚', '陈', '寻宝人', '缪尔赛思', 'Misery', '小贾斯汀', '铃兰', '苏苏洛', '昆图斯',
    '巫恋', '三船光平', '雅拉', '渡桥', 'Mechanist', '布丁', '拜松', '复奏', '杜遥夜', '玛恩纳',
    '休露丝', '贾维', '车尔尼', '怒潮凛冬', '坚雷',
  ];
  assert.deepEqual(pools[0].map(id => m.gd.band(id).name).sort(), expectedNames.sort());
  const { id, cards } = ps.personalChoice;
  assert.equal(cards.length, 2);
  const idx = cards.findIndex(card => card.id === 'band_amiya');
  assert.equal(m.handle(ps.playerId, { t: 'g.choice', choiceId: id, idx }).ok, true);
  assert.equal(ps.commandView(), null, 'the chosen command is passive');
  assert.equal(ps.privateView().effectBandId, 'band_amiya');
  assert.equal(ps.battleInput().bandId, 'band_amiya');
  assert.equal(ps.bandId, 'band_random');
  assert.equal(ps.offerCommandReplacement(3), true);
  assert.equal(ps.personalChoice.cards.length, 3);
  assert.deepEqual(pools[1], pools[0].filter(id => id !== 'band_amiya'));

  m.round++;
  assert.equal(ps.effectBandId(), 'band_random', 'a followers choice applies to its own round');
});

test('followers offer two commands once per prep and can execute an active pick while retaining the strategy', t => {
  const { m, ps } = setup(t);
  ps.bandId = 'band_random'; m.round = 4; m.enterPrep();
  const offer = structuredClone(ps.personalChoice);
  assert.equal(offer.kind, 'command');
  assert.equal(offer.cards.length, 2);
  assert.notEqual(offer.cards[0].id, offer.cards[1].id);
  assert.equal(ps.commandView(), null);
  assert.ok(ps.setReady(true).error);
  ps.offerRoundCommand(); assert.deepEqual(ps.personalChoice, offer, 're-render/re-entry does not redraw candidates');
  // A supported zero-cost click command provides a concrete gameplay assertion.
  ps.personalChoice.cards[0] = { kind: 'command', id: 'band_fund' };
  assert.equal(m.handle(ps.playerId, { t: 'g.choice', choiceId: offer.id, idx: 0 }).ok, true);
  assert.equal(ps.bandId, 'band_random');
  assert.equal(ps.commandView().bandId, 'band_fund');
  assert.equal(ps.personalChoice, null);
  const before = ps.funds;
  assert.equal(m.handle(ps.playerId, { t: 'g.command', ...ps.commandView() }).ok, true);
  assert.ok(ps.funds > before);
  assert.ok(m.handle(ps.playerId, { t: 'g.choice', choiceId: offer.id, idx: 0 }).error);
  m.round++; ps.startRound(m.round); m.enterPrep();
  assert.notEqual(ps.personalChoice.id, offer.id);
  assert.equal(ps.personalChoice.round, m.round);
  assert.equal(ps.commandView(), null, 'old command is unavailable until this round is selected');
  assert.ok(m.handle(ps.playerId, { t: 'g.choice', choiceId: offer.id, idx: 0 }).error, 'old round cannot pick');
});

test('followers candidates survive checkpoints, and automatic resolution uses an offered command', t => {
  const { m, ps } = setup(t);
  ps.bandId = 'band_random'; m.round = 5; m.enterPrep();
  const offer = structuredClone(ps.personalChoice);
  const copy = setup(t).m;
  assert.equal(restoreMatch(copy, snapshotMatch(m), { createRngFromState, log: { warn() {} } }), true);
  const restored = copy.players.get(ps.playerId);
  assert.deepEqual(restored.personalChoice, offer);
  restored.offerRoundCommand(); assert.deepEqual(restored.personalChoice, offer);
  assert.equal(copy.autoPickPersonalChoice(restored, 'random').ok, true);
  assert.ok(offer.cards.some(c => c.id === restored.effectBandId()));
  assert.equal(restored.personalChoice, null);
  assert.equal(m.autoPickPersonalChoice(ps, 'bot').ok, true);
  assert.ok(offer.cards.some(c => c.id === ps.effectBandId()));
});

test('only the followers owner receives candidates; teammates and spectators cannot inspect or submit them', t => {
  const spectator = 's_spec';
  const { h, m, ps } = setup(t, { spectators: [spectator] });
  const peer = m.order[1];
  ps.bandId = 'band_random'; peer.bandId = 'band_fund';
  m.round = 4; m.enterPrep();
  const pending = structuredClone(ps.personalChoice);
  assert.equal(pending.cards.length, 2);
  assert.equal(peer.personalChoice, null);
  assert.equal(peer.privateView().personalChoice, null);
  assert.equal(peer.privateView().canReady, true, 'a teammate does not wait for this personal choice');
  peer.offerRoundCommand(); assert.equal(peer.personalChoice, null);
  m.flush(true);
  const containsOffer = view => JSON.stringify(view).includes(pending.id);
  assert.equal(containsOffer(m.publicView()), false);
  assert.ok(h.allTo(ps.playerId, 'm.private').some(containsOffer));
  assert.ok(h.allTo(peer.playerId, 'm.private').every(view => !containsOffer(view)));
  assert.equal(h.allTo(spectator, 'm.private').length, 0);
  assert.ok(m.handle(peer.playerId, { t: 'g.choice', idx: 0, choiceId: pending.id }).error);
  assert.equal(m.handle(spectator, { t: 'g.choice', idx: 0, choiceId: pending.id }).error, 'SPECTATOR');
  assert.deepEqual(ps.personalChoice, pending, 'other players cannot consume or replace the offer');
  assert.equal(m.handle(spectator, { t: 'g.watch', fieldId: `n:${ps.playerId}` }).ok, true);
  assert.equal(containsOffer(h.lastTo(spectator, 'm.field')), false, 'scouting does not expose the candidates');
});

test('personal command UI rejects another owner or a player without the followers strategy', t => {
  const { m, ps } = setup(t);
  ps.bandId = 'band_random'; m.round = 4; m.enterPrep();
  const pub = m.publicView(), priv = ps.privateView();
  assert.equal(normalizePersonalChoice(pub, priv, m.order[1].playerId), null);
  assert.equal(normalizePersonalChoice(pub, { ...priv, bandId: 'band_fund' }, ps.playerId), null);
  assert.equal(normalizePersonalChoice(pub, null, 's_spec'), null);
});

test('restored ABYSS and high solo protocol modes retain bounty rounds and apply selected bounty enemies', t => {
  for (const options of [{ difficulty: 'ABYSS' }, { mode: 'solo', difficulty: '9', humans: 1 }, { mode: 'solo', difficulty: '20', humans: 1 }]) {
    const { m } = setup(t, options);
    m.startRound(3); m.enterSpDraft();
    assert.equal(m.phase, 'SP_DRAFT');
    assert.equal(m.sp.family, 'bounty', m.gd.modeId);
    assert.ok(m.sp.cards.length > 0);
    const ps = m.players.get(m.spTurn()), card = m.sp.cards[0];
    assert.equal(m.handle(ps.playerId, { t: 'g.choice', idx: 0 }).ok, true);
    assert.ok(ps.bounties.some(b => b.card.enemyKey === card.enemyKey && b.card.coin === card.coin));
    assert.ok(ps.privateView().nextEnemies.some(e => e.enemyKey === card.enemyKey && e.tag === 'bounty'));
  }
});

test('explicit mode schedules take precedence over third-season fallback aliases', t => {
  const modified = { ...data, choices: { ...data.choices, schedule: { ...data.choices.schedule,
    mode_multi_abyss: { rounds: { 3: { families: [{ family: 'supply', weight: 1 }] } } } } } };
  const { m } = setup(t, { difficulty: 'ABYSS', data: modified });
  assert.equal(generateDraft(m.gd, m.rngDraft, 3).family, 'supply');
});

/** 让一次 offerRoundCommand 的候选里一定包含 targetId：候选由 m.rngMeta.shuffle 抽出，这里只把目标提到首位。 */
function offerWithCommand(m, targetId, fn) {
  const original = m.rngMeta.shuffle;
  m.rngMeta.shuffle = (ids) => {
    const out = original(ids);
    const i = out.indexOf(targetId);
    if (i > 0) { out.splice(i, 1); out.unshift(targetId); }
    return out;
  };
  try {
    return fn();
  } finally {
    m.rngMeta.shuffle = original;
  }
}

test('a once-per-simulation followers command is re-drawn fresh after being used up', t => {
  // 用户报告：追随者策略里「每场模拟限1次」的指令用完后，后面再次刷到仍继承了剩余使用次数；官服会直接刷新成未使用。
  const { m, ps } = setup(t);
  ps.bandId = 'band_random'; m.round = 4;
  offerWithCommand(m, 'band_copy', () => m.enterPrep());
  const offer = ps.personalChoice;
  assert.equal(offer.kind, 'command');
  const idx = offer.cards.findIndex(c => c.id === 'band_copy');
  assert.ok(idx >= 0, '幻画为真 is one of this round candidates');
  // 幻画为真的目标是我方干员
  const rec = Object.values(data.chess).find(c => !c.isGolden && !c.isDiy && c.tier === 2 && m.pool.has(c.chessId));
  const piece = ps.acquireChess(rec.chessId, { source: 'test' });
  assert.equal(m.handle(ps.playerId, { t: 'g.choice', choiceId: offer.id, idx }).ok, true);
  const first = ps.commandView();
  assert.equal(first.bandId, 'band_copy');
  assert.equal(first.available, true);
  assert.equal(first.remaining, 1);
  // 用掉这张每场模拟限1次的指令
  assert.equal(ps.useCommand({ ...first, uid: piece.uid }).ok, true);
  const spent = ps.commandView();
  assert.equal(spent.available, false);
  assert.equal(spent.reason, '指令使用次数已用尽');
  assert.equal(spent.remaining, 0);
  assert.equal(ps.counters['command:band_copy'].uses, 1);
  // 下一回合再次刷到同一条指令：生成候选时它的指令状态被清空，因此选中后是一张全新未使用的指令
  m.round = 5; ps.startRound(m.round);
  offerWithCommand(m, 'band_copy', () => m.enterPrep());
  assert.equal(ps.commandView(), null, 'the previous draw is gone until this round is picked');
  const again = ps.personalChoice;
  const idx2 = again.cards.findIndex(c => c.id === 'band_copy');
  assert.ok(idx2 >= 0, '幻画为真 is offered again');
  assert.equal(ps.counters['command:band_copy'], undefined, 'a re-drawn candidate starts from a clean command state');
  assert.equal(m.handle(ps.playerId, { t: 'g.choice', choiceId: again.id, idx: idx2 }).ok, true);
  const fresh = ps.commandView();
  assert.equal(fresh.bandId, 'band_copy');
  assert.equal(fresh.available, true);
  assert.equal(fresh.remaining, 1);
  assert.equal(fresh.revision, 0);
  // 非 band_random 的玩家调用 offerRoundCommand 不清空任何东西（其它策略的指令状态不受影响）
  ps.bandId = 'band_copy';
  ps.counters['command:band_copy'] = { uses: 1, round: 4, roundUses: 1 };
  ps.offerRoundCommand();
  assert.deepEqual(ps.counters['command:band_copy'], { uses: 1, round: 4, roundUses: 1 });
  assert.equal(ps.personalChoice, null);
});
