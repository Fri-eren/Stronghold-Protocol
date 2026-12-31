// The solo 「不限时」 server flag and the version's time lines (DESIGN §35.23.10): this branch's room has no switch —
// only the briefing reads the flag — and the lobby card keeps its untimed line; every msgid has English with no CJK.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ROOM = readFileSync(path.join(ROOT, 'public/js/screens/room.js'), 'utf8');
const LOBBY = readFileSync(path.join(ROOT, 'public/js/screens/lobby.js'), 'utf8');
const PICKER = readFileSync(path.join(ROOT, 'public/js/ui/versionPicker.js'), 'utf8');
const EN = JSON.parse(readFileSync(path.join(ROOT, 'public/i18n/en.json'), 'utf8'));

const roomMod = () => import(pathToFileURL(path.join(ROOT, 'public/js/screens/room.js')).href);
const verMod = () => import(pathToFileURL(path.join(ROOT, 'public/js/versions.js')).href);

const room = (o = {}) => ({
  code: 'ABCD', hostId: 'h', mode: 'solo', difficulty: 'NORMAL',
  seats: [{ seat: 0, playerId: 'h', name: 'Host', isBot: false, ready: false, connected: true }],
  ...o,
});
const v1 = { id: 'act1autochess', rules: { soloTimed: true } };
const v2 = { id: 'act2autochess@V2_1', rules: {} };

const MSGIDS = [
  '不限时',
  '模拟设置',
  '休整每轮 300 秒，机变 150 秒',
  '每轮 300 秒',
  '独立模拟中每轮休整限时 300 秒，机变 150 秒',
  '关闭本局休整与机变的计时。官方为休整期每轮 300 秒、机变 150 秒。',
  '核心规则已按该版本。悬赏抽取、部分数值和六名敌人的攻击前摇仍是推算',
  '休整期与机变阶段不限时',
];

test('soloUnlimitedOption: this branch has no room switch; the briefing only reads the flag', async () => {
  const { soloUnlimitedOption, aiLastOption } = await roomMod();
  const { soloTimeMsgid } = await verMod();
  // 本分支的等待室没有「不限时」开关：room.js 头注释里的 ⚙ 只有 人数上限 / AI 队友最后选择 / 无限火力，
  // 不导出 soloUnlimitedOption，也不发送 room.setSoloUnlimited（上游 UI 线的这个入口未移植）。
  assert.equal(soloUnlimitedOption, undefined, '本分支房间没有该选项助手');
  assert.doesNotMatch(ROOM, /room\.setSoloUnlimited/, '等待室不发送该消息');
  // 「只对计时 solo 生效、只有创建者可改」是本分支服务端的规则（server/lobby.js setSoloUnlimited / create），
  // 由 test/lobby-solo-unlimited.test.js 覆盖；本分支客户端没有发出该消息的入口。
  // 「键缺席即为关」由简报的真实读取方式决定：只有 room.soloUnlimited === true 才按不限时说话。
  assert.match(ROOM, /unlimited: room\.soloUnlimited === true/);
  const briefOf = (r) => soloTimeMsgid('brief', { timed: true, unlimited: r.soloUnlimited === true });
  assert.equal(briefOf(room()), '独立模拟中每轮休整限时 300 秒，机变 150 秒');
  assert.equal(briefOf(room({ soloUnlimited: true })), '独立模拟中休整期与机变阶段不限时');
  // 其余选项助手仍按原样工作：solo 房间没有 AI 队友最后选择，co-op 只有创建者可改。
  assert.equal(aiLastOption(room(), 'h'), null, 'solo still has no AI switch');
  assert.deepEqual(aiLastOption(room({ mode: 'coop', aiPicksLast: true }), 'h'), { on: true, editable: true });
  assert.deepEqual(aiLastOption(room({ mode: 'coop', aiPicksLast: true, hostId: 'other' }), 'g'), { on: true, editable: false });
});

test('solo time lines: 300/150 when timed and off, the untimed lines otherwise, nothing while unknown', async () => {
  const { soloTimeMsgid, soloTimedOf } = await verMod();
  assert.equal(soloTimedOf({ version: v1 }, 'act1autochess'), true);
  assert.equal(soloTimedOf({ version: v1 }, 'act1autochess@V1_1'), null, 'still showing another version');
  assert.equal(soloTimedOf({ version: v2 }, 'act2autochess@V2_1'), false);
  assert.equal(soloTimedOf({}, 'act2autochess'), false);
  assert.equal(soloTimedOf(null, null), false);

  assert.equal(soloTimeMsgid('brief', { timed: true, unlimited: false }), '独立模拟中每轮休整限时 300 秒，机变 150 秒');
  assert.equal(soloTimeMsgid('brief', { timed: true, unlimited: true }), '独立模拟中休整期与机变阶段不限时');
  assert.equal(soloTimeMsgid('brief', { timed: false }), '独立模拟中休整期与机变阶段不限时');
  assert.equal(soloTimeMsgid('brief', { timed: null }), '');
  assert.equal(soloTimeMsgid('card', { timed: true, unlimited: false }), '休整每轮 300 秒，机变 150 秒');
  assert.equal(soloTimeMsgid('card', { timed: false }), '休整期与机变阶段不限时');
  assert.equal(soloTimeMsgid('short', { timed: true, unlimited: false }), '每轮 300 秒');
  assert.equal(soloTimeMsgid('short', { timed: true, unlimited: true }), '不限时');
  assert.equal(soloTimeMsgid('short', { timed: false }), '');
});

test('the briefing, the lobby card and the picker say this branch\'s lines through t(); en.json has the English', () => {
  // 本分支等待室的简报用 soloTimeMsgid 经 t() 说出这一版的时间规则；房间没有「不限时」开关，所以不发
  // room.setSoloUnlimited（上游 UI 线的入口未移植，服务端消息仍保留）。
  assert.match(ROOM, /soloTimeMsgid\('brief', \{ timed: soloTimedOf\(data\.get\('config'\), roomVersion\(room\)\), unlimited: room\.soloUnlimited === true \}\)/);
  assert.match(ROOM, /t\(soloBrief\)/);
  assert.doesNotMatch(ROOM, /room\.setSoloUnlimited/);
  // 本分支大厅「独立模拟」卡片固定写「休整期与机变阶段不限时」（第二期下半的默认），没有上游的
  // soloUnlimited 偏好、data-testid="solo-unlimited" 或按版本变化的时间行。
  assert.ok(LOBBY.includes("points: [N_('1 名博士'), N_('休整期与机变阶段不限时')]"));
  assert.doesNotMatch(LOBBY, /soloUnlimited/);
  assert.doesNotMatch(LOBBY, /data-testid="solo-unlimited"/);
  assert.ok(PICKER.includes("t('核心规则已按该版本。悬赏抽取、部分数值和六名敌人的攻击前摇仍是推算')"));
  assert.ok(!PICKER.includes('部分规则仍按第二期下半，正在逐步复刻'));
  for (const zh of MSGIDS) {
    assert.equal(typeof EN[zh], 'string', `en.json: ${zh}`);
    assert.ok(EN[zh].length > 0 && !/[一-鿿]/.test(EN[zh]), `English for ${zh}: ${EN[zh]}`);
  }
});
