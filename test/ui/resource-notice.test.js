import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasSeenResourceNotice, markResourceNoticeSeen, resourceNoticeKey, RESOURCE_NOTICE_QQ } from '../../public/js/ui/resourceNoticeStorage.js';

/** The one-time "full package" notice is remembered per browser and server, so re-joining stays quiet. */
test('the package notice is remembered per server', () => {
  const store = new Map();
  const storage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(String(key), String(value)) };
  assert.equal(hasSeenResourceNotice(storage, 'a.example'), false);
  markResourceNoticeSeen(storage, 'a.example');
  assert.equal(hasSeenResourceNotice(storage, 'a.example'), true);
  assert.equal(hasSeenResourceNotice(storage, 'b.example'), false, 'another server has its own notice');
  assert.equal(resourceNoticeKey('a.example'), 'sp.resource-notice.a.example.v1');
  assert.equal(RESOURCE_NOTICE_QQ, '981342556');
  // A private-mode storage that throws must not look "already seen": the notice simply appears again.
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.equal(hasSeenResourceNotice(broken, 'a.example'), false);
  assert.doesNotThrow(() => markResourceNoticeSeen(broken, 'a.example'));
});
