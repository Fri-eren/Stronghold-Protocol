// 房间弹幕 (房间交流的显示方式): with the toggle on, every line AND every emote of the OTHER doctors floats across the
// room — your own messages never do. Emotes come from the recorded chat lines (`{ emote }`, the same history the panel
// shows), so a sticker is drawn exactly once and cannot be missed when the live m.emote bubble path changes.
import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { EmoteArt } from './emotes.js';
import { useStore } from '../store.js';
import { settingsStore } from './settingsStore.js';

const LANES = 5;
const TTL_MS = 9000;

export function RoomDanmaku({ myId, class: cls = null }) {
  // 设置 →「房间弹幕」 (ui/settings.js): one local switch for the whole room screen, so it follows the settings modal live
  const enabled = useStore((s) => s.danmaku, Object.is, settingsStore);
  const messages = useStore((s) => s.chat.messages) || [];
  const seats = useStore((s) => s.room?.seats) || [];
  const clockOffset = useStore((s) => Number(s.clock?.offset) || 0);
  const [items, setItems] = useState([]);
  const seq = useRef(0);
  const seenChat = useRef(null);
  // the welcome / join history arrives after this screen may already be mounted; the first snapshot is not live danmaku
  const hydrated = useRef(false);
  const timers = useRef(new Set());
  useEffect(() => () => { for (const id of timers.current) clearTimeout(id); timers.current.clear(); }, []);

  useEffect(() => {
    const lastChat = messages.length ? Number(messages[messages.length - 1].id) || 0 : 0;
    // Enabling the overlay starts from NOW: the history already in the store is not replayed as a wall of danmaku.
    if (!enabled) { seenChat.current = lastChat; return; }
    if (!messages.length) return;
    const nameOf = (playerId) => seats.find((s) => s && s.playerId === playerId)?.name || '';
    const enqueue = (fresh) => {
      if (!fresh.length) return;
      const batch = fresh.map((f) => ({
        id: ++seq.current, kind: f.kind, text: f.text, emoteId: f.emoteId, name: nameOf(f.playerId),
        lane: seq.current % LANES, dur: 8 + (seq.current % 4),
      }));
      setItems((list) => [...list, ...batch]);
      for (const item of batch) {
        const id = setTimeout(() => {
          timers.current.delete(id);
          setItems((list) => list.filter((x) => x.id !== item.id));
        }, TTL_MS);
        timers.current.add(id);
      }
    };
    const usable = (m) => (Number(m.id) || 0) > 0 && m.playerId !== myId
      && (typeof m.emote === 'string' && m.emote || typeof m.text === 'string' && m.text);
    const asFresh = (m) => (typeof m.emote === 'string' && m.emote
      ? { kind: 'emote', emoteId: m.emote, playerId: m.playerId }
      : { kind: 'text', text: m.text, playerId: m.playerId });
    // The first snapshot may be the room's 50-line history (m.chatState) delivered just after this screen mounted:
    // only lines stamped after the screen opened become danmaku, never the backlog.
    if (!hydrated.current) {
      hydrated.current = true;
      const cutoff = Date.now() + clockOffset - 2000;
      seenChat.current = lastChat;
      enqueue(messages.filter((m) => usable(m) && (Number(m.at) || 0) >= cutoff).map(asFresh));
      return;
    }
    if (lastChat <= seenChat.current) return;
    const fresh = messages.filter((m) => (Number(m.id) || 0) > seenChat.current && usable(m)).map(asFresh);
    seenChat.current = lastChat;
    enqueue(fresh);
  }, [enabled, messages, seats, myId, clockOffset]);

  if (!enabled) return null;
  return html`<div class=${cls ? `rs-danmaku ${cls}` : 'rs-danmaku'} aria-hidden="true">
    ${items.map((item) => html`<div key=${item.id} class="rs-danmaku__item"
        style=${`--lane:${item.lane};--dur:${item.dur}s`}>
      ${item.kind === 'emote'
        ? html`<${EmoteArt} id=${item.emoteId} class="rs-danmaku__emote" />`
        : html`<span class="rs-danmaku__text">${item.name ? html`<b>${item.name}</b>` : null}${item.text}</span>`}
    </div>`)}
  </div>`;
}
