// test/ui/lobby-modes.test.js — the hub's 个人模拟 / 联合模拟 switch (screens/lobbyModes.js): the lobby owns the side
// drawn (LobbyModes is controlled: `group` in, `onGroup` out) and remembers it in this browser
// (`sp.pref.lobby.simGroup`, store.js loadPref), so coming back from a room or a match does not fall back to 个人模拟.
// Hook-free views drawn as vnode trees; the preference is pure, localStorage stubbed as in the other ui/ tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });

const { LobbyModes, lobbyGroupPreference } = await import('../../public/js/screens/lobbyModes.js');

function* walk(v) {
  if (Array.isArray(v)) { for (const x of v) yield* walk(x); return; }
  if (!v || typeof v !== 'object') return;
  yield v;
  yield* walk(v.props?.children);
}
const hasClass = (v, c) => typeof v?.props?.class === 'string' && v.props.class.split(/\s+/).includes(c);
const find = (tree, pred) => [...walk(tree)].filter(pred);
const byClass = (tree, c) => find(tree, (v) => hasClass(v, c));
const textOf = (v) => (v == null || typeof v === 'boolean' ? '' : typeof v !== 'object' ? String(v) : Array.isArray(v) ? v.map(textOf).join('') : textOf(v.props?.children));
const buttons = (tree) => find(tree, (v) => v.type === 'button');

test('the switch draws the side the lobby passes and reports a click', () => {
  const picked = [];
  const coop = LobbyModes({ group: 'coop', onGroup: (g) => picked.push(g), onSolo: () => {}, onCreate: () => {}, onFind: () => {}, onInvite: () => {} });
  const sw = buttons(byClass(coop, 'hub-sim__switch')[0]);
  assert.deepEqual(sw.map((b) => textOf(b)), ['个人模拟', '联合模拟']);
  assert.deepEqual(sw.map((b) => b.props['aria-pressed']), [false, true], '联合模拟 is the side remembered');
  sw[0].props.onClick();
  assert.deepEqual(picked, ['solo'], 'a click tells the lobby which side to remember');

  const modes = byClass(coop, 'hub-sim__mode');
  assert.equal(modes[0].props.disabled, false, '联合模拟: 同盟模拟 is open');
  assert.match(textOf(modes[0]), /同盟模拟/);
  assert.match(textOf(byClass(coop, 'hub-sim__mode--main')[0]), /搜寻队友/);

  const solo = LobbyModes({ group: 'solo', onGroup: () => {}, onSolo: () => {}, onCreate: () => {}, onFind: () => {}, onInvite: () => {} });
  const soloModes = byClass(solo, 'hub-sim__mode');
  assert.equal(soloModes[0].props.disabled, true, '个人模拟: 极速模拟 is not open in this version');
  assert.match(textOf(soloModes[0]), /极速模拟/);
  assert.match(textOf(byClass(solo, 'hub-sim__mode--main')[0]), /独立模拟/);
});

test('lobbyGroupPreference: the switch’s own pick, else the mode card opened last, else 个人模拟', () => {
  const clear = () => { for (const k of [...mem.keys()]) mem.delete(k); };
  clear();
  assert.equal(lobbyGroupPreference(), 'solo', 'a fresh browser starts on 个人模拟');
  mem.set('sp.pref.lobby.simulation', JSON.stringify('coop'));
  assert.equal(lobbyGroupPreference(), 'coop', 'a browser that only opened 同盟模拟 follows the card');
  mem.set('sp.pref.lobby.simGroup', JSON.stringify('solo'));
  assert.equal(lobbyGroupPreference(), 'solo', 'the switch’s own pick wins');
  mem.set('sp.pref.lobby.simGroup', JSON.stringify('firepower'));
  assert.equal(lobbyGroupPreference(), 'coop', 'a stored value that is not a side is ignored');
  clear();
  assert.equal(lobbyGroupPreference(), 'solo', 'storage cleared: back to the fresh default');
});
