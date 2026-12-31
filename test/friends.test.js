// 好友 / 申请 / 黑名单 (server/friends.js, P3): symmetric friendship, directed requests, blocking both ways.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFriendStore } from '../server/friends.js';

const fresh = async () => (await createFriendStore({}).load());

test('申请 → 接受：双方互为好友，申请从两边清掉', async () => {
  const s = await fresh();
  await s.request('a', 'b');
  assert.deepEqual(s.list('a').outgoing.map((r) => r.id), ['b']);
  assert.deepEqual(s.list('b').incoming.map((r) => r.id), ['a']);
  await s.request('b', 'a');
  await s.accept('b', 'a');
  assert.deepEqual([s.list('a').friends, s.list('b').friends], [['b'], ['a']]);
  assert.deepEqual([s.list('a').outgoing, s.list('b').incoming], [[], []]);
  assert.deepEqual([s.list('b').outgoing, s.list('a').incoming], [[], []]);
});

test('重复申请 / 自己加自己 / 已是好友 都会被拒绝', async () => {
  const s = await fresh();
  await assert.rejects(s.request('a', 'a'), (e) => e.code === 'FRIEND_SELF');
  await s.request('a', 'b');
  await assert.rejects(s.request('a', 'b'), (e) => e.code === 'ALREADY_REQUESTED');
  await s.accept('b', 'a');
  await assert.rejects(s.request('a', 'b'), (e) => e.code === 'ALREADY_FRIENDS');
  await assert.rejects(s.accept('b', 'a'), (e) => e.code === 'NO_REQUEST');
});

test('拒绝 / 撤回：双向申请都清空，不产生好友关系', async () => {
  const s = await fresh();
  await s.request('a', 'b');
  await s.decline('b', 'a');
  assert.deepEqual([s.list('a').outgoing, s.list('b').incoming, s.list('a').friends], [[], [], []]);
});

test('撤回发出的申请保留对方发来的申请', async () => {
  const s = await fresh();
  await s.request('a', 'b');
  await s.request('b', 'a');
  await s.decline('a', 'b', 'outgoing');
  assert.deepEqual(s.list('a').outgoing, []);
  assert.deepEqual(s.list('b').incoming, []);
  assert.deepEqual(s.list('a').incoming.map((r) => r.id), ['b']);
  assert.deepEqual(s.list('b').outgoing.map((r) => r.id), ['a']);
});

test('黑名单：解除好友、清掉双向申请，之后不能再发申请；移出后恢复', async () => {
  const s = await fresh();
  await s.request('a', 'b');
  await s.accept('b', 'a');
  await s.block('a', 'b');
  assert.deepEqual([s.list('a').friends, s.list('b').friends, s.list('a').blocked], [[], [], ['b']]);
  await assert.rejects(s.request('b', 'a'), (e) => e.code === 'FRIEND_BLOCKED');
  assert.equal(await s.blocks('a', 'b'), true);
  await s.unblock('a', 'b');
  assert.deepEqual(s.list('a').blocked, []);
  await s.request('b', 'a');   // allowed again
  assert.deepEqual(s.list('a').incoming.map((r) => r.id), ['b']);
});

test('移除好友是双向的；获赞累加', async () => {
  const s = await fresh();
  await s.request('a', 'b');
  await s.accept('b', 'a');
  await s.remove('a', 'b');
  assert.deepEqual([s.list('a').friends, s.list('b').friends], [[], []]);
  assert.equal(await s.like('a'), 1);
  assert.equal(await s.like('a'), 2);
});
