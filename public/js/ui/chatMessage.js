// One chat line in the WeChat-like layout shared by the room / lobby panels: the avatar, name, #number and time on one
// row, the text (or the official emote picture) in a bubble below it; your own lines mirror to the right.
import { html } from './components.js';
import { AvatarFrame } from './components.js';
import { EmoteArt } from './emotes.js';
import { t } from '../../../shared/i18n.js';

const cx = (...parts) => parts.filter(Boolean).join(' ');
const clock = (at) => { try { return new Date(Number(at) || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };

/**
 * @param {{ m: any, myId: string|null, class?: string }} props `m`: a recorded chat line (m.chat / m.lobbyChat payload)
 */
export function ChatMessage({ m, myId, class: cls }) {
  const me = m.playerId === myId;
  const name = m.name || t('博士');
  const tag = m.tag ? `#${m.tag}` : '';
  return html`<li class=${cx('chat-msg', me && 'is-me', cls)}>
    <div class="chat-msg__head">
      <${AvatarFrame} name=${name} src=${m.avatar || null} size="sm" class="chat-msg__avatar" />
      <div class="chat-msg__meta">
        <b class="chat-msg__name">${name}</b>${tag ? html`<span class="chat-msg__tag">${tag}</span>` : null}
        <time class="chat-msg__time">${clock(m.at)}</time>
      </div>
    </div>
    <div class="chat-msg__body">${m.emote
      ? html`<${EmoteArt} id=${m.emote} class="chat-msg__emote" />`
      : html`<span class="chat-msg__bubble">${m.text}</span>`}</div>
  </li>`;
}
