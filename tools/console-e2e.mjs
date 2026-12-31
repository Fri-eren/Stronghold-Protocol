import WebSocket from 'ws';

const URL = process.env.SP_URL || 'ws://127.0.0.1:3999/ws';
let seq = 1;
const log = (...a) => console.log(...a);
const ws = new WebSocket(URL);
const pending = new Map();
const inbox = [];
let waiters = [];

ws.on('message', (raw) => {
  const m = JSON.parse(raw.toString());
  inbox.push(m);
  if (m.rid && pending.has(m.rid)) {
    const p = pending.get(m.rid); pending.delete(m.rid); p(m);
  }
  for (const w of [...waiters]) if (w.pred(m)) { waiters = waiters.filter((x) => x !== w); w.res(m); }
});
const send = (t, fields = {}) => new Promise((res, rej) => {
  const rid = seq++;
  const timer = setTimeout(() => { pending.delete(rid); rej(new Error('timeout ' + t)); }, 8000);
  pending.set(rid, (m) => { clearTimeout(timer); res(m); });
  ws.send(JSON.stringify({ t, ...fields, rid }));
});
const waitFor = (pred, ms = 12000) => new Promise((res, rej) => {
  const hit = inbox.find(pred);
  if (hit) return res(hit);
  const w = { pred, res };
  waiters.push(w);
  setTimeout(() => { waiters = waiters.filter((x) => x !== w); rej(new Error('wait timeout')); }, ms);
});
const expectOk = (m, label) => {
  if (m.t !== 'ok') throw new Error(label + ' -> ' + JSON.stringify(m));
  log('ok  ', label);
};

await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
ws.send(JSON.stringify({ t: 'hello', name: 'devtest', rid: 0 }));
const welcome = await waitFor((m) => m.t === 'welcome');
log('welcome', welcome.playerId, 'diyKitted', Array.isArray(welcome.diyKitted) ? welcome.diyKitted.length : 'n/a');

// room.start waits for every page to load and check the room's content set (room.contentReady; CONTENT_NOT_READY
// otherwise) — a real page sends this after loading, so the script does too
const contentReady = async (state) => {
  const cs = state && state.content && state.content.cs;
  if (cs) expectOk(await send('room.contentReady', { cs }), 'room.contentReady');
};

expectOk(await send('room.create', { mode: 'solo', difficulty: 'FUNNY' }), 'room.create');
const st1 = await waitFor((m) => m.t === 'room.state' && m.code);
log('room', st1.code, 'consoleEnabled', st1.consoleEnabled);
if (st1.consoleEnabled !== false) throw new Error('consoleEnabled should start false');

// the switch the 同盟设置 row sends: room.console.enable / room.console.disable (server/lobby.js enableConsole)
expectOk(await send('room.console.enable'), 'room.console.enable');
const st2 = await waitFor((m) => m.t === 'room.state' && m.consoleEnabled === true);
log('consoleEnabled after enable:', st2.consoleEnabled);
await contentReady(st2);

expectOk(await send('room.start'), 'room.start');
const priv = await waitFor((m) => m.t === 'm.private', 20000);
log('match started; private.console =', JSON.stringify(priv.console));
if (priv.console?.roundLimit !== 0 || priv.console?.totalLimit !== 0) throw new Error('console must advertise unlimited use');

expectOk(await send('g.console', { kind: 'funds', amount: 123 }), 'g.console funds');
const p2 = await waitFor((m) => m.t === 'm.private' && m.funds === 123, 8000);
log('funds now', p2.funds, 'console uses', JSON.stringify(p2.console));

const chessIds = ['chess_char_1_01_a', 'chess_char_1_05_a'];
let granted = 0;
for (const id of chessIds) {
  const r = await send('g.console', { kind: 'chess', id });
  log('g.console chess', id, '->', r.t, r.code || '');
  if (r.t === 'ok') granted++;
}
if (!granted) throw new Error('no chess grant accepted');
// equipment: at least one grant accepted (the exact shop ids follow the room's data set)
const itemIds = ['chess_item_5_02_e_a', 'chess_item_5_02_e_b'];
let itemsGranted = 0;
for (const id of itemIds) {
  const r = await send('g.console', { kind: 'item', id });
  log('g.console item', id, '->', r.t, r.code || '');
  if (r.t === 'ok') itemsGranted++;
}
if (!itemsGranted) throw new Error('no equipment grant accepted');
expectOk(await send('g.console', { kind: 'bond', id: 'yanShip', amount: 2 }), 'g.console bond');
const p3 = await waitFor((m) => m.t === 'm.private' && m.console?.totalUses >= 3, 8000);
log('console usage', JSON.stringify(p3.console));
const end = await send('g.console', { kind: 'end' });
log('g.console end ->', end.t, end.code || '');
if (end.t === 'ok') log('  (end accepted at this phase)');
const bad = await send('g.console', { kind: 'nonsense' });
log('bad kind ->', bad.t, bad.code || '');
if (bad.t !== 'error') throw new Error('bad kind should be refused');
const t = await send('g.test', { cmd: 'funds', args: { amount: 500 } });
log('g.test funds ->', t.t, t.code || '');
if (t.t !== 'ok') throw new Error('devCommands g.test should be accepted for the host');

// a room that did not opt in refuses grants
const oldCode = st2.code;
await send('g.leave');
await waitFor((m) => m.t === 'room.state' && m.inMatch === false, 15000);
expectOk(await send('room.create', { mode: 'solo', difficulty: 'FUNNY' }), 'room.create #2');
const st3 = await waitFor((m) => m.t === 'room.state' && m.code && m.code !== oldCode);
log('room2', st3.code, 'consoleEnabled', st3.consoleEnabled);
if (st3.consoleEnabled !== false) throw new Error('a new room starts with the console off');
// enable then disable leaves the room opted out, and the switch's other half is exercised
expectOk(await send('room.console.enable'), 'room.console.enable (then disable)');
await waitFor((m) => m.t === 'room.state' && m.consoleEnabled === true, 8000);
expectOk(await send('room.console.disable'), 'room.console.disable');
await waitFor((m) => m.t === 'room.state' && m.consoleEnabled === false, 8000);
await contentReady(st3);
expectOk(await send('room.start'), 'room.start #2');
await waitFor((m) => m.t === 'm.private' && m.console && m.console.enabled === false, 20000);
const refused = await send('g.console', { kind: 'funds', amount: 5 });
log('g.console in an opted-out room ->', refused.t, refused.code || '');
if (refused.t !== 'error' || refused.code !== 'BAD_MSG') throw new Error('console must be refused in an opted-out room');
ws.close();
log('E2E OK');
