import WebSocket from 'ws';
const URL = process.env.SP_URL || 'ws://127.0.0.1:3999/ws';
let seq = 1;
const ws = new WebSocket(URL);
const pending = new Map();
const inbox = [];
let waiters = [];
ws.on('message', (raw) => {
  const m = JSON.parse(raw.toString());
  inbox.push(m);
  if (m.rid && pending.has(m.rid)) { const p = pending.get(m.rid); pending.delete(m.rid); p(m); }
  for (const w of [...waiters]) if (w.pred(m)) { waiters = waiters.filter((x) => x !== w); w.res(m); }
});
const send = (t, fields = {}) => new Promise((res, rej) => {
  const rid = seq++;
  const timer = setTimeout(() => { pending.delete(rid); rej(new Error('timeout ' + t)); }, 8000);
  pending.set(rid, (m) => { clearTimeout(timer); res(m); });
  ws.send(JSON.stringify({ t, ...fields, rid }));
});
const waitFor = (pred, ms = 15000) => new Promise((res, rej) => {
  const hit = inbox.find(pred);
  if (hit) return res(hit);
  const w = { pred, res }; waiters.push(w);
  setTimeout(() => { waiters = waiters.filter((x) => x !== w); rej(new Error('wait timeout')); }, ms);
});
const ok = (m, label) => { if (m.t !== 'ok') throw new Error(label + ' -> ' + JSON.stringify(m)); console.log('ok  ', label); };

await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
ws.send(JSON.stringify({ t: 'hello', name: 'diytest', rid: 0 }));
await waitFor((m) => m.t === 'welcome');
ok(await send('room.create', { mode: 'solo', difficulty: 'FUNNY' }), 'room.create');
const st = await waitFor((m) => m.t === 'room.state' && m.code);
const pick = { chess_char_5_diy1_a: { charId: 'char_4247_oxi', skillIndex: 0, uniEquipId: null } };
ok(await send('room.diy', { picks: pick }), 'room.diy (塔露拉 in the tier-5 slot)');
// the 同盟设置 switch (room.console.enable); the DIY picks sent above ride into the match with the room
ok(await send('room.console.enable'), 'room.console.enable');
await waitFor((m) => m.t === 'room.state' && m.consoleEnabled === true, 8000);
// room.start waits for every page to have loaded and checked the room's content set (CONTENT_NOT_READY otherwise)
if (st.content && st.content.cs) ok(await send('room.contentReady', { cs: st.content.cs }), 'room.contentReady');
ok(await send('room.start'), 'room.start');
const priv = await waitFor((m) => m.t === 'm.private', 20000);
console.log('private.diy =', JSON.stringify(priv.diy));
ok(await send('g.console', { kind: 'chess', id: 'chess_char_5_diy1_a' }), 'g.console chess chess_char_5_diy1_a (自选槽)');
const p2 = await waitFor((m) => m.t === 'm.private' && m.console && m.console.totalUses >= 1, 10000);
console.log('hand[0]:', JSON.stringify((p2.hand || [])[0]).slice(0, 700));
const all = [...(p2.hand || []), ...(p2.temp || [])].filter(Boolean);
const piece = all.find((x) => x.chessId === 'chess_char_5_diy1_a' || x.id === 'chess_char_5_diy1_a');
if (!piece) throw new Error('the granted 自选 piece is not in the preparation area');
console.log('granted piece:', JSON.stringify(piece).slice(0, 200));
ws.close();
console.log('DIY CONSOLE GRANT OK');
