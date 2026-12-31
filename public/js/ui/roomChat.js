// 房间交流 (a room's own chat, independent of the in-match 交流 panel): text + the official emotes, the last 50 lines
// the server keeps in room.chatMessages and the same m.chat stream. The lines stay in store.chat.messages, so when the
// match starts the in-match panel continues the conversation (聊天记录同步到对局). The same panel has a 大厅 tab
// (server-wide 大厅交流): a room host can recruit players who are still in the lobby without leaving the room.
import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html, Icon } from './components.js';
import { EmoteArt } from './emotes.js';
import { ChatMessage } from './chatMessage.js';
import { useStore } from '../store.js';
import { net } from '../net.js';
import { actions } from './gameActions.js';
import { toastError } from './toasts.js';
import { EMOTES } from '../../../shared/constants.js';
import { t } from '../../../shared/i18n.js';

const cx = (...parts) => parts.filter(Boolean).join(' ');

/** The room's 交流 button (bottom-left, above the footer) and its 房间 / 大厅 panel. */
export function RoomChat({ myId }) {
  const chat = useStore((s) => s.chat);
  const lobby = useStore((s) => s.lobbyChat);
  const online = useStore((s) => s.connection.status === 'online');
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const seen = useRef(null);
  const messages = Array.isArray(chat.messages) ? chat.messages : [];
  const lobbyMessages = Array.isArray(lobby?.messages) ? lobby.messages : [];
  useEffect(() => {
    const last = messages.length ? Number(messages[messages.length - 1].id) || 0 : 0;
    if (seen.current === null) { seen.current = last; return; }
    if (last > seen.current) {
      if (!open) setUnread((n) => Math.min(99, n + messages.filter((m) => m.playerId !== myId && (Number(m.id) || 0) > seen.current).length));
      seen.current = last;
    }
  }, [messages, open, myId]);
  useEffect(() => { if (open) setUnread(0); }, [open]);
  if (!chat.enabled) return null;
  return html`<div class="roomchat">
    <button type="button" class=${cx('roomchat__btn', open && 'is-on')} aria-expanded=${open} title=${t('房间交流')}
      onClick=${() => setOpen((v) => !v)}><${Icon} name="chat" /><span>${t('交流')}</span>
      ${unread ? html`<b class="roomchat__badge">${unread > 99 ? '99+' : unread}</b>` : null}</button>
    ${open ? html`<${RoomChatPanel} messages=${messages} lobbyMessages=${lobbyMessages} myId=${myId} online=${online}
      muted=${!!chat.mutedUntil && chat.mutedUntil > Date.now()} onClose=${() => setOpen(false)} />` : null}
  </div>`;
}

function RoomChatPanel({ messages, lobbyMessages, myId, online, muted, onClose }) {
  const [tab, setTab] = useState('room');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [emotesOpen, setEmotesOpen] = useState(false);
  const listRef = useRef(null);
  const lobbyTab = tab === 'lobby';
  const shown = lobbyTab ? lobbyMessages : messages;
  useEffect(() => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; }, [shown, tab]);
  const length = [...draft].length;
  const submit = async (e) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending || !online || muted) return;
    setSending(true);
    try {
      if (lobbyTab) { await net.request('lobby.chat', { text }); setDraft(''); }
      else if (await actions.chat(text)) setDraft('');
    } catch (err) {
      toastError(err);
    } finally { setSending(false); }
  };
  const sendEmote = async (id) => {
    try {
      // 房间 / 大厅内发表情都不播音效（表情音效只在对局里），所以直接发协议，不走带 sfx 的 actions.emote
      await net.request(lobbyTab ? 'lobby.emote' : 'g.emote', { id });
      setEmotesOpen(false);
    } catch (err) { toastError(err); }
  };
  return html`<section class="roomchat__panel" role="dialog" aria-label=${t('交流')}>
    <header class="roomchat__head">
      <div class="roomchat__tabs" role="tablist" aria-label=${t('交流频道')}>
        <button type="button" role="tab" aria-selected=${!lobbyTab ? 'true' : 'false'}
          class=${cx('roomchat__tab', !lobbyTab && 'is-on')} onClick=${() => { setTab('room'); setEmotesOpen(false); }}>${t('房间')}</button>
        <button type="button" role="tab" aria-selected=${lobbyTab ? 'true' : 'false'}
          class=${cx('roomchat__tab', lobbyTab && 'is-on')} onClick=${() => { setTab('lobby'); setEmotesOpen(false); }}>${t('大厅交流')}</button>
      </div>
      <span>${lobbyTab ? t('同服务器所有在线玩家可见，方便招募') : t('本房间可见；开局后同步到对局聊天')}</span>
      <button type="button" class="roomchat__close" onClick=${onClose} aria-label=${t('关闭')}><${Icon} name="close" /></button>
    </header>
    <ol class="roomchat__list" ref=${listRef} aria-live="polite">
      ${shown.length
        ? shown.map((m) => html`<${ChatMessage} key=${`${m.playerId}:${m.id}`} m=${m} myId=${myId} />`)
        : html`<li class="roomchat__empty">${lobbyTab ? t('大厅还没有人说话，来打个招呼吧') : t('还没有人说话，来打个招呼吧')}</li>`}
    </ol>
    ${emotesOpen ? html`<div class="roomchat__emotes" role="group" aria-label=${t('表情')}>
      ${EMOTES.map((id) => html`<button key=${id} type="button" class="roomchat__emote" title=${id} disabled=${!online || muted}
        onClick=${() => sendEmote(id)}><${EmoteArt} id=${id} /></button>`)}
    </div>` : null}
    <form class="roomchat__form" onSubmit=${submit}>
      <button type="button" class=${cx('roomchat__emoji', emotesOpen && 'is-on')} onClick=${() => setEmotesOpen((v) => !v)}
        aria-expanded=${emotesOpen} aria-label=${t('表情')} title=${t('表情')}><${Icon} name="chat" /></button>
      <input value=${draft} maxlength="60" autocomplete="off" placeholder=${t('请文明交流')} disabled=${!online || muted}
        aria-label=${t('聊天消息')}
        onInput=${(e) => { e.currentTarget.value = [...e.currentTarget.value].slice(0, 30).join(''); setDraft(e.currentTarget.value); }} />
      <span class="roomchat__count num">${length}/30</span>
      <button type="submit" disabled=${sending || !online || muted || !draft.trim()}>${t('发送')}</button>
    </form>
  </section>`;
}
