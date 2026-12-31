// Developer console (同盟设置 → 开发者控制台, off by default, stored per browser): a local, read-only diagnostic
// console for the room and the match. It never talks to the server and never changes the match: commands print the
// client's own view (room / match / players / version / battle runner / render stats) so a bug report can carry the
// actual state. Opening it needs the switch in 同盟设置 — nothing is shown while it is off.
import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { N_, t } from '../../../shared/i18n.js';

const KEY = 'sp.devConsole';

/** The console is opt-in: the switch in 同盟设置 writes this flag (default off). */
export function devConsoleEnabled() { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } }
export function setDevConsoleEnabled(on) {
  try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* private mode */ }
  try { dispatchEvent(new Event('sp:devconsole')); } catch { /* no window */ }
}
export function toggleDevConsole() { setDevConsoleEnabled(!devConsoleEnabled()); return devConsoleEnabled(); }

// 作弊 / 调试命令: forwarded to the server's tested g.test commands (host only, Match.devCommands). The console never
// mutates the match itself — the server applies the primitive and pushes the new state like any other action.
const CHEATS = {
  gold: (a) => ['funds', { amount: Number(a[0]) }],
  funds: (a) => ['funds', { amount: Number(a[0]) }],
  chess: (a) => ['chess', { id: String(a[0] || '') }],
  item: (a) => ['item', { id: String(a[0] || '') }],
  bond: (a) => ['bond', { id: String(a[0] || ''), layers: Number(a[1]) }],
  round: (a) => ['round', { round: Number(a[0]) }],
  phase: (a) => ['phase', { name: String(a[0] || '') }],
  lp: (a) => ['lp', { value: Number(a[0]) }],
  hp: (a) => ['hp', { value: Number(a[0]) }],
  teamlp: (a) => ['teamLp', { value: Number(a[0]) }],
  level: () => ['level', {}],
  bounty: (a) => ['bounty', { enemyKey: String(a[0] || '') }],
  strategy: (a) => ['strategy', { id: String(a[0] || '') }],
  timers: (a) => ['timers', { on: String(a[0]) === 'on' }],
  raw: (a) => [String(a[0] || ''), JSON.parse(a.slice(1).join(' ') || '{}')],
};

const HELP = [
  'help                 this list',
  N_('— 作弊 / 调试 (仅房主；服务器 SP_DEV_COMMANDS=0 可关闭) —'),
  N_('gold <n>             set 金币 (funds)'),
  'chess <id>           grant an operator (adds to hand)',
  'item <id>            grant an item',
  N_('bond <id> <n>        set persistent bond layers (n ≤ 层数上限)'),
  'round <n>            jump to round n (no live battle)',
  'phase <prep|combat|sp|advance|battleCheck>   jump the phase',
  'lp <n> | hp <n> | teamLp <n>   set LP / boss pool HP / team LP',
  'level                one shop level up',
  'bounty <enemyKey>    add a bounty enemy',
  'strategy <id>        switch strategy (band)',
  'timers on|off        hold / release phase timers',
  'end                  fast-forward the armed phase timer',
  N_('dummy                (未实现) 在运行中的战场生成木偶'),
  'raw <cmd> <json>     any g.test command, e.g. raw shop {"slots":[...]}',
  N_('— 诊断 —'),
  'room                 room key / mode / difficulty / capacity / content',
  'match                phase, round, deadline, fields, unit counts',
  'players              every seat with LP, ready, connected',
  'me                   my own private view (LP, shop, ready)',
  'fields               per-field status of this match',
  'battle               battle runner entries (the F10 panel)',
  'render               renderer stats (fps, scale, resolution)',
  'version              client build / content version',
  'prefs                local preferences (skins, portraits, console)',
  'clear                clear this log',
];

const clip = (v, n = 4000) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v, null, 1);
  return s && s.length > n ? s.slice(0, n) + ' …' : String(s);
};

function pickRoom(room) {
  if (!room) return null;
  return {
    id: room.id, key: room.key, name: room.name, hostId: room.hostId, mode: room.mode,
    difficulty: room.difficulty, capacity: room.capacity, state: room.state,
    content: room.content ? { vanilla: room.content.vanilla, id: room.content.id, name: room.content.name } : null,
    seats: (room.seats || []).map((s) => ({ playerId: s.playerId, name: s.name, ready: s.ready, isBot: s.isBot, left: s.left })),
  };
}

function pickMatch(pub, priv, players, myId) {
  if (!pub) return null;
  return {
    phase: pub.phase, round: pub.round, deadline: pub.deadline, paused: pub.paused,
    teamLp: pub.teamLp, matchesLeft: pub.matchesLeft, aliveCount: pub.aliveCount,
    fields: (pub.fields || []).map((f) => ({ fieldId: f.fieldId, kind: f.kind, live: f.live, players: f.players, local: !!f.local })),
    me: priv ? { playerId: myId, lp: priv.lp, alive: priv.alive, ready: priv.ready, gold: priv.gold, shop: priv.shop?.level ?? null } : null,
    players: (players || []).map((p) => ({ playerId: p.playerId, name: p.name, lp: p.lp, alive: p.alive, ready: p.ready, connected: p.connected, isBot: p.isBot })),
  };
}

/** Mount once per screen: renders nothing unless the switch is on and the player opened it. */
export function DevConsole({ getCtx }) {
  const [on, setOn] = useState(() => devConsoleEnabled());
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState(() => ['SDC // stronghold developer console — type "help"']);
  const [draft, setDraft] = useState('');
  const [history, setHistory] = useState([]);
  const [hi, setHi] = useState(-1);
  const bodyRef = useRef(null);
  const inputRef = useRef(null);
  const lastJson = useRef('');

  useEffect(() => {
    const sync = () => setOn(devConsoleEnabled());
    addEventListener('sp:devconsole', sync);
    return () => removeEventListener('sp:devconsole', sync);
  }, []);

  useEffect(() => { if (!on) setOpen(false); }, [on]);
  useEffect(() => {
    if (!on) return undefined;
    const onKey = (e) => {
      if (e.key === 'F8' || (e.key === '`' && e.ctrlKey && e.shiftKey)) { e.preventDefault(); setOpen((v) => !v); }
      else if (e.key === 'Escape' && open) setOpen(false);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [on, open]);
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);
  useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight; }, [lines]);

  if (!on) return null;

  const say = (text) => setLines((ls) => [...ls, text].slice(-400));

  const run = (raw) => {
    const cmd = String(raw || '').trim();
    if (!cmd) return;
    say('> ' + cmd);
    setHistory((h) => [cmd, ...h].slice(0, 50));
    setHi(-1);
    const ctx = (typeof getCtx === 'function' && getCtx()) || {};
    const parts = cmd.split(/\s+/);
    const name = parts[0].toLowerCase();
    const args = parts.slice(1);
    // 作弊命令 → the server's g.test (host only). `end` fast-forwards the running phase timer.
    if (CHEATS[name] || name === 'end' || name === 'dummy') {
      if (name === 'dummy') { say(t('生成测试木偶：暂未实现（需要在运行中的战场里注入单位）')); return; }
      let spec;
      try { spec = name === 'end' ? ['phase', { name: 'advance' }] : CHEATS[name](args); } catch (e) { say('bad args: ' + (e && e.message)); return; }
      const [tcmd, targs] = spec;
      const client = ctx.net;
      if (!client) { say('not connected'); return; }
      Promise.resolve(client.request('g.test', { cmd: tcmd, args: targs }))
        .then((res) => say(tcmd + ' ok' + (res && res.detail ? ' — ' + res.detail : '')))
        .catch((err) => say(tcmd + ' refused: ' + (err && (err.code || err.message) || String(err))));
      return;
    }
    let out = null;
    try {
      if (name === 'help' || name === '?') { say(HELP.map(line => t(line)).join('\n')); return; }
      if (name === 'clear') { setLines([]); return; }
      if (name === 'room') out = pickRoom(ctx.room);
      else if (name === 'match') out = pickMatch(ctx.pub, ctx.priv, ctx.players, ctx.myId);
      else if (name === 'players') out = (ctx.players || []).map((p) => ({ playerId: p.playerId, name: p.name, lp: p.lp, alive: p.alive, ready: p.ready, connected: p.connected, isBot: p.isBot }));
      else if (name === 'me') out = ctx.priv ? { ...ctx.priv } : null;
      else if (name === 'fields') out = (ctx.pub?.fields || []).map((f) => ({ fieldId: f.fieldId, kind: f.kind, live: f.live, players: f.players, local: !!f.local, speed: f.speed }));
      else if (name === 'battle') out = globalThis.__spBattleInfo ? globalThis.__spBattleInfo() : 'battle runner not mounted';
      else if (name === 'render') out = globalThis.__spRenderStats ? globalThis.__spRenderStats() : 'renderer stats not exposed';
      else if (name === 'version') out = { version: ctx.version || globalThis.__spVersion || null, build: document.querySelector('meta[name=build]')?.content || null, ua: navigator.userAgent };
      else if (name === 'prefs') {
        const prefs = {};
        try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!k) continue; if (k.startsWith('sp.') || k === KEY) prefs[k] = localStorage.getItem(k); } } catch { /* private mode */ }
        out = prefs;
      } else if (name === 'copy') {
        const text = lastJson.current || '';
        navigator.clipboard?.writeText(text).then(() => say('copied ' + text.length + ' chars'), () => say('copy failed'));
        return;
      } else {
        say('unknown command: ' + name + ' (try "help")');
        return;
      }
      if (out == null) { say('(nothing here)'); return; }
      lastJson.current = JSON.stringify(out, null, 1);
      say(clip(out));
    } catch (e) {
      say('error: ' + (e && e.message ? e.message : String(e)));
    }
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); const v = draft; setDraft(''); run(v); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); const n = Math.min(history.length - 1, hi + 1); if (n >= 0) { setHi(n); setDraft(history[n]); } }
    else if (e.key === 'ArrowDown') { e.preventDefault(); const n = Math.max(-1, hi - 1); setHi(n); setDraft(n < 0 ? '' : history[n]); }
    else e.stopPropagation();
  };

  return html`<div class="sdc" role="dialog" aria-label=${t('开发者控制台')}>
    <div class="sdc__head">
      <span class="sdc__title">DEV CONSOLE</span>
      <button type="button" class="sdc__btn" onClick=${() => setOpen((v) => !v)} aria-expanded=${open}>${open ? t('收起') : t('展开')}</button>
      <button type="button" class="sdc__btn" onClick=${() => { setDevConsoleEnabled(false); }}>${t('关闭')}</button>
    </div>
    ${open ? html`<div class="sdc__body" ref=${bodyRef}>
      <pre class="sdc__log">${lines.join('\n')}</pre>
      <input ref=${inputRef} class="sdc__input" value=${draft} placeholder=${t('输入命令，回车执行（help 查看全部）')}
        onInput=${(e) => setDraft(e.target.value)} onKeyDown=${onKeyDown} spellcheck=${false} />
    </div>` : null}
  </div>`;
}
