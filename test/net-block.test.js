import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../server/index.js';
import { BLOCK_IPS, NetBlock, createNetBlock, normalizeBlockIp, parseNetBlockMode } from '../server/netBlock.js';
import { TestClient } from './helpers/wsClient.js';

const quietLog = () => { const lines = []; return { lines, info: (m) => lines.push(m), warn: (m) => lines.push(m), error: (m) => lines.push(m) }; };

test('the deny list is 84 unique addresses, with no junk', () => {
  assert.equal(BLOCK_IPS.size, 84);
  for (const ip of BLOCK_IPS) assert.ok(BLOCK_IPS.has(normalizeBlockIp(ip)), ip);
});

test('a listed address is refused before any lookup; an ordinary one is not', () => {
  const block = new NetBlock();
  assert.equal(block.check('60.249.21.30').reason, 'ip');
  assert.equal(block.check('60.249.21.30').blocked, true);
  assert.equal(block.check('::ffff:60.249.21.30').reason, 'ip', 'a mapped spelling cannot slip past a literal');
  assert.equal(block.check('202.96.128.86').blocked, false);
  assert.equal(block.check('203.0.113.9').blocked, false, 'an unlisted address is not a licence to block');
  assert.equal(block.check('not-an-ip').blocked, false);
  assert.equal(block.stats().byIp, 3);
});

test('mode and address normalization: default on, off disables everything, junk stays junk', () => {
  assert.equal(parseNetBlockMode(), true);
  assert.equal(parseNetBlockMode(' OFF '), false);
  assert.throws(() => parseNetBlockMode('maybe'), RangeError);
  assert.equal(normalizeBlockIp('::ffff:60.249.21.30'), '60.249.21.30');
  assert.equal(normalizeBlockIp('2001:0db8:0:0:0:0:0:1'), '2001:db8::1');
  for (const junk of ['', ' ', '1.2.3', 'example.com', null, undefined, 42]) assert.equal(normalizeBlockIp(junk), null);
  const off = new NetBlock({ enabled: false });
  assert.equal(off.check('60.249.21.30').blocked, false);
});

test('the startup line names the IP list and no longer warns about the removed ASN / country layers', () => {
  const log = quietLog();
  const block = createNetBlock({ log });
  assert.ok(log.lines.some((l) => l.includes('[netblock] on: 84 IP')), log.lines.join(' | '));
  assert.ok(!log.lines.some((l) => l.includes('ASN 库不可用')));
  assert.ok(!log.lines.some((l) => l.includes('国家库不可用')));
  assert.equal(block.stats().ips, 84);
});

async function serve(t, options = {}) {
  const logs = [];
  const log = { info: (m) => logs.push(String(m)), warn: (m) => logs.push(String(m)), error: (m) => logs.push(String(m)), debug() {} };
  const srv = await startServer({ host: '127.0.0.1', port: 0, workers: 0, stateFile: 'off', log, trustProxy: true,
    allowForeignConnections: true, limitForeignSessions: false, httpApiMainlandOnly: false, ...options });
  t.after(() => srv.close());
  return { srv, logs };
}

test('a listed address is refused on the document and the upgrade; an unlisted one plays', async (t) => {
  const { srv, logs } = await serve(t);
  assert.ok(logs.some((l) => l.includes('[netblock] on')), logs.join(' | '));
  const res = await fetch(srv.url, { headers: { 'X-Real-IP': '60.249.21.30' } });
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { code: 'FOREIGN_CONNECTIONS_DISABLED', msg: '本服务器暂时仅对中国大陆服务' });
  assert.equal((await fetch(srv.url + '/healthz', { headers: { 'X-Real-IP': '60.249.21.30' } })).status, 200, 'monitoring stays reachable');
  assert.ok(logs.some((l) => l.includes('connection.netBlock.denied')));
  const allowed = await TestClient.connect(srv.url.replace('http:', 'ws:') + '/ws', { wsOptions: { headers: { 'X-Real-IP': '202.96.128.86' } } });
  t.after(() => allowed.close());
  assert.equal((await allowed.hello('Mainland')).t, 'welcome');
  await assert.rejects(TestClient.connect(srv.url.replace('http:', 'ws:') + '/ws', { wsOptions: { headers: { 'X-Real-IP': '60.249.21.30' } } }), /403/);
});

test('SP_NET_BLOCK=off turns the list off without touching the foreign gate', async (t) => {
  const { srv } = await serve(t, { netBlockMode: 'off' });
  assert.equal((await fetch(srv.url, { headers: { 'X-Real-IP': '60.249.21.30' } })).status, 200);
  assert.equal((await fetch(srv.url, { headers: { 'X-Real-IP': '114.114.114.114' } })).status, 200);
});
