// 大厅交流 (server-wide lobby chat, server/lobby.js `lobbyChatSend`): one bottom-left button, one panel. Any connected
// player of THIS server sees the same lines; it needs no room. The text rules are the room chat's (≤30 chars, moderation,
// 1 s cooldown) and the welcome replays the last 50 lines.
import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html, Icon } from './components.js';
import { EmoteArt } from './emotes.js';
import { ChatMessage } from './chatMessage.js';
import { useStore } from '../store.js';
import { net } from '../net.js';
import { toastError } from './toasts.js';
import { EMOTES } from '../../../shared/constants.js';
import { t } from '../../../shared/i18n.js';

const cx = (...parts) => parts.filter(Boolean).join(' ');

/** The bottom-left entry of the lobby: unread lines on the button while the panel is closed. */
export function LobbyChatButton() {
  const enabled = useStore((s) => s.chat.enabled);
  const online = useStore((s) => s.connection.status === 'online');
  const myId = useStore((s) => s.me.playerId);
  const messages = useStore((s) => s.lobbyChat?.messages) || [];
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const seen = useRef(null);
  useEffect(() => {
    const last = messages.length ? Number(messages[messages.length - 1].id) || 0 : 0;
    if (seen.current === null) { seen.current = last; return; }
    if (last > seen.current) {
      if (!open) {
        const fresh = messages.filter((m) => m.playerId !== myId && (Number(m.id) || 0) > seen.current).length;
        if (fresh) setUnread((n) => Math.min(99, n + fresh));
      }
      seen.current = last;
    }
  }, [messages, open, myId]);
  useEffect(() => { if (open) setUnread(0); }, [open]);
  if (!enabled) return null;
  return html`<div class="lobbychat">
    <button type="button" class=${cx('lobbychat__btn', open && 'is-on')} aria-expanded=${open} title=${t('大厅交流')}
      onClick=${() => setOpen((v) => !v)}><${Icon} name="chat" /><span>${t('大厅交流')}</span>
      ${unread ? html`<b class="lobbychat__badge">${unread > 99 ? '99+' : unread}</b>` : null}</button>
    ${open ? html`<${LobbyChatPanel} messages=${messages} myId=${myId} online=${online} onClose=${() => setOpen(false)} />` : null}
  </div>`;
}

function LobbyChatPanel({ messages, myId, online, onClose }) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [emotesOpen, setEmotesOpen] = useState(false);
  const listRef = useRef(null);
  useEffect(() => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; }, [messages]);
  const submit = async (e) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending || !online) return;
    setSending(true);
    try {
      await net.request('lobby.chat', { text });
      setDraft('');
    } catch (err) {
      toastError(err);
    } finally {
      setSending(false);
    }
  };
  return html`<section class="lobbychat__panel" role="dialog" aria-label=${t('大厅交流')}>
    <header class="lobbychat__head">
      <b>${t('大厅交流')}</b><span>${t('同服务器所有在线玩家可见')}</span>
      <button type="button" class="lobbychat__close" onClick=${onClose} aria-label=${t('关闭')}><${Icon} name="close" /></button>
    </header>
    <ol class="lobbychat__list" ref=${listRef} aria-live="polite">
      ${messages.length
        ? messages.map((m) => html`<${ChatMessage} key=${`${m.playerId}:${m.id}`} m=${m} myId=${myId} />`)
        : html`<li class="lobbychat__empty">${t('还没有人说话，来打个招呼吧')}</li>`}
    </ol>
    ${emotesOpen ? html`<div class="lobbychat__emotes" role="group" aria-label=${t('表情')}>
      ${EMOTES.map((id) => html`<button key=${id} type="button" class="lobbychat__emote" title=${id} disabled=${!online || sending}
        onClick=${async () => { try { await net.request('lobby.emote', { id }); setEmotesOpen(false); } catch (err) { toastError(err); } }}>
        <${EmoteArt} id=${id} /></button>`)}
    </div>` : null}
    <form class="lobbychat__form" onSubmit=${submit}>
      <button type="button" class=${cx('lobbychat__emoji', emotesOpen && 'is-on')} onClick=${() => setEmotesOpen((v) => !v)}
        aria-expanded=${emotesOpen} aria-label=${t('表情')} title=${t('表情')}><${Icon} name="chat" /></button>
      <input value=${draft} maxlength="60" autocomplete="off" placeholder=${t('请文明交流')} disabled=${!online || sending}
        aria-label=${t('大厅交流')}
        onInput=${(e) => { e.currentTarget.value = [...e.currentTarget.value].slice(0, 30).join(''); setDraft(e.currentTarget.value); }} />
      <button type="submit" disabled=${sending || !online || !draft.trim()}>${t('发送')}</button>
    </form>
  </section>`;
}
