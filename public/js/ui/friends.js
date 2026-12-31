// 好友 (P3, 2026-10-29) — the real module behind the hub tile, the room's 邀请好友 and the settlement's 加好友.
//
// The lists live on the server (/api/friends/*, server/friends.js); this file keeps the store the other screens read
// (`friendsStore.data.friends` rows carry name/tag so the settlement can tell an existing friend) and renders the panel.
import { html, MicroLabel, Icon, Modal, Button } from './components.js';
import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { render } from '../../vendor/preact.module.js';
import { createStore, useStore } from '../store.js';
import { toast } from './toasts.js';
import { t } from '../../../shared/i18n.js';
import { useCurrentAccount, currentAccount, onAccountChange, openAccountPanel } from './accounts.js';
import { store, selectRoute } from '../store.js';
import { ERR } from '../../../shared/constants.js';
import { loadFriends, loadInvites, searchPlayers, friendAction, requestByQQ, requestByPlayer, inviteFriend, dismissInvite, FriendApiError } from './friendApi.js';
import { net } from '../net.js';
import { recoverImageError } from '../image.js';

export const THUMB = 'M2 10h4v11H2zm6 11V10l5-8 1.2.6c.9.5 1.3 1.5 1.1 2.5L14.6 9H20a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18.6 21z';
export const ADD_FRIEND = 'M9 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM2 20c0-3.5 3.1-6 7-6s7 2.5 7 6v1H2zM19 7h2v3h3v2h-3v3h-2v-3h-3v-2h3z';
export const Glyph = ({ d, cls }) => html`<svg class=${['fglyph', cls].filter(Boolean).join(' ')} viewBox="0 0 24 24" aria-hidden="true"><path d=${d} /></svg>`;

/** The active account's /api/friends payload and panel state. */
export const friendsStore = createStore({ data: null, accountId: null, open: false, tab: 'list' });

let styled = false;
function ensureStyle() {
  if (styled) return;
  styled = true;
  const st = document.createElement('style');
  st.textContent = `
.frd-tile{display:flex;align-items:center;gap:.12rem;width:100%;padding:.14rem .16rem;font:inherit;text-align:left;
  color:var(--text-md);background:linear-gradient(135deg,#0d1512,#16221d);border:1px solid var(--line-2);cursor:pointer}
.frd-tile:hover{border-color:var(--mint-500)}
.frd-tile__ico{display:grid;place-items:center;width:.5rem;height:.5rem;flex:none;color:var(--mint-400);border:1px solid var(--line-2)}
.frd-tile__name{font-size:.24rem;font-weight:900;color:var(--text-hi)}
.frd-tile__on{font-size:.16rem;font-weight:700;color:var(--mint-400)}
.frd-tile__inv{padding:0 .06rem;font-size:.14rem;color:#08221b;background:var(--mint-400,#5df0c6)}
.frd{display:flex;flex-direction:column;gap:.12rem;min-width:0}
.frd__me{display:flex;align-items:center;gap:.1rem;font-size:.15rem;color:var(--text-lo)}
.frd__me b{color:var(--text-hi);font-size:.17rem}
.frd__search{display:flex;gap:.08rem}
.frd__input{flex:1 1 auto;min-width:0;height:max(.34rem,26px);padding:0 .1rem;font:inherit;font-size:.16rem;
  color:var(--text-hi);background:rgba(0,0,0,.35);border:1px solid var(--line-2)}
.frd__input:focus{outline:none;border-color:var(--mint-500)}
.frd__tabs{display:flex;gap:.06rem;border-bottom:1px solid var(--line-2)}
.frd__tab{flex:1 1 0;padding:.08rem 0;font:inherit;font-size:.16rem;font-weight:700;color:var(--text-lo);background:none;border:none;border-bottom:2px solid transparent;cursor:pointer}
.frd__tab.is-on{color:var(--mint-400);border-bottom-color:var(--mint-500)}
.frd__section{margin:.08rem 0 0;font-size:.16rem;color:var(--text-lo)}
.frd__list{display:flex;flex-direction:column;gap:.06rem;max-height:3.4rem;overflow-y:auto}
.frd__row{display:flex;align-items:center;gap:.1rem;padding:.08rem .1rem;border:1px solid var(--line-2);background:rgba(0,0,0,.25)}
.frd__pic{display:grid;place-items:center;width:.44rem;height:.44rem;flex:none;overflow:hidden;font-size:.2rem;font-weight:900;
  color:#0a1f19;background:var(--mint-700)}
.frd__pic img{width:100%;height:100%;object-fit:cover}
.frd__who{display:flex;flex-direction:column;gap:.02rem;min-width:0;flex:1 1 auto}
.frd__name{font-size:.17rem;font-weight:700;color:var(--text-hi);overflow-wrap:anywhere}
.frd__tag{font-size:.13rem;color:var(--text-lo)}
.frd__acts{display:flex;gap:.06rem;flex:none}
.frd__empty{padding:.3rem .1rem;font-size:.15rem;color:var(--text-dim);text-align:center}
`;
  document.head.appendChild(st);
}

let inFlight = null;
let lastLoadedAt = 0;
let lastWrite = 0;
let pendingWrite = Promise.resolve(null);

/** One request in flight, at most one per 3 s (a burst of mounts — hub tile + panel + settle — must not hit the API rate limit). */
export function refreshFriends({ force = false } = {}) {
  const accountId = currentAccount()?.id;
  if (!accountId) return Promise.resolve(null);
  if (inFlight?.accountId === accountId) return inFlight.promise;
  if (!force && friendsStore.get().accountId === accountId && Date.now() - lastLoadedAt < 3000) {
    return Promise.resolve(friendsStore.get().data);
  }
  const startedAt = lastWrite;
  const promise = loadFriends().then((data) => {
    if (currentAccount()?.id !== accountId) return null;
    if (lastWrite !== startedAt) return friendsStore.get().data;
    lastLoadedAt = Date.now();
    friendsStore.set({ data, accountId });
    return data;
  }, (error) => {
    if (error instanceof FriendApiError && error.status === 401 && currentAccount()?.id === accountId) {
      friendsStore.set({ data: null, accountId: null });
    }
    return null;
  }).finally(() => { if (inFlight?.promise === promise) inFlight = null; });
  inFlight = { accountId, promise };
  return promise;
}

async function writeFriends(request) {
  const accountId = currentAccount()?.id;
  if (!accountId) throw new FriendApiError('AUTH_REQUIRED', 401);
  const write = pendingWrite.then(async () => {
    if (currentAccount()?.id !== accountId) throw new FriendApiError('AUTH_REQUIRED', 401);
    const data = await request();
    if (currentAccount()?.id !== accountId) throw new FriendApiError('AUTH_REQUIRED', 401);
    lastWrite++;
    friendsStore.set({ data, accountId });
    return data;
  });
  pendingWrite = write.catch(() => null);
  return write;
}

function useFriendLists() {
  const { me, loaded } = useCurrentAccount();
  const id = me?.id;
  const data = useStore((s) => s.accountId === id ? s.data : null, Object.is, friendsStore);
  const [failedFor, setFailedFor] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!id) return;
    let active = true;
    setFailedFor(null);
    void refreshFriends({ force: true }).then((result) => {
      if (active && !result) setFailedFor(id);
    });
    return () => { active = false; };
  }, [id, attempt]);
  return { me, loaded, data, failed: id && failedFor === id, retry: () => setAttempt((previous) => previous + 1) };
}

function FriendLoadState({ me, loaded, failed, retry, onClose, loginHint = null }) {
  if (!loaded) return html`<p class="frd__empty" role="status">${t('加载中…')}</p>`;
  if (!me) return html`<div class="frd__empty">${loginHint ? html`<p>${loginHint}</p>` : null}<${Button} size="sm" variant="primary"
    onClick=${() => { onClose(); openAccountPanel(); }}>${t('登录 / 注册')}<//></div>`;
  if (failed) return html`<div class="frd__empty"><${Button} size="sm" variant="ghost" onClick=${retry}>${t('加载失败，请重试')}<//></div>`;
  return html`<p class="frd__empty" role="status">${t('加载中…')}</p>`;
}

function friendError(error) {
  switch (error?.code) {
    case 'AUTH_REQUIRED': return t('登录已过期，请重新登录。');
    case 'ALREADY_FRIENDS': return t('已是好友');
    case 'ALREADY_REQUESTED': return t('已申请');
    case 'RATE_LIMITED': return t('操作过于频繁');
    default: return t('操作失败，请稍后再试。');
  }
}

/** 待处理的申请数 (the hub tile's badge). */
export function pendingCount() { const data = friendsStore.get().data; return data ? data.incoming.length : 0; }

/** 加好友: needs the other account id (the settlement passes a playerId, which carries no account id by design). */
export async function requestFriend({ id = null, playerId = null } = {}) {
  if (!id && !playerId) throw new Error(t('无法添加好友：对方的账号信息不可见。'));
  return writeFriends(() => id ? friendAction('request', id) : requestByPlayer(playerId));
}

function Person({ p, children, name = p.name, detail = null }) {
  const pic = p.avatar ? html`<img crossorigin="anonymous" src=${p.avatar} alt="" onError=${(event) => recoverImageError(event)} />` : [...(p.name || '?')][0];
  return html`<div class="frd__row">
    <span class="frd__pic">${pic}</span>
    <span class="frd__who"><span class="frd__name">${name || t('已注销账号')}</span>
      ${detail ? html`<span class="frd__tag">${detail}</span>`
        : p.tag ? html`<span class="frd__tag">#${p.tag}${p.online ? ' · ' + t('在线') : ''}</span>` : null}</span>
    <span class="frd__acts">${children}</span>
  </div>`;
}

const inviteKey = ({ id, code, at }) => `${id}:${code}:${at ?? ''}`;

function InviteRows({ invites, onJoin, onIgnore = null }) {
  const [busy, setBusy] = useState(false);
  const [confirmSwitch, setConfirmSwitch] = useState(null);
  const roomCode = useStore((s) => s.room?.code);
  const pending = useRef(false);
  const needsConfirmation = (invite) => roomCode && roomCode !== invite.code && confirmSwitch !== inviteKey(invite);
  useEffect(() => {
    if (!confirmSwitch) return;
    const timer = setTimeout(() => setConfirmSwitch(null), 5000);
    return () => clearTimeout(timer);
  }, [confirmSwitch]);
  const respond = async (invite, join) => {
    if (pending.current) return;
    if (join && needsConfirmation(invite)) {
      setConfirmSwitch(inviteKey(invite));
      return;
    }
    setConfirmSwitch(null);
    pending.current = true;
    setBusy(true);
    try {
      let joined = false;
      if (join) {
        try {
          if (roomCode !== invite.code) await net.request('room.join', { code: invite.code });
          joined = true;
          onJoin();
        } catch (error) {
          toast(error?.message || t('加入失败，请稍后再试。'), 'error');
          if (error?.code !== ERR.ROOM_NOT_FOUND) return;
        }
      }
      try {
        await writeFriends(() => dismissInvite(invite));
        if (!joined) onIgnore?.();
      } catch (error) {
        toast(friendError(error), 'error');
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return html`<div class="frd__list">
    ${invites.map((row) => html`<${Person} key=${inviteKey(row)} p=${row} detail=${row.code} name=${t('{name} 邀请你加入同盟', { name: row.name || t('已注销账号') })}>
      <${Button} size="sm" variant="primary" disabled=${busy} onClick=${() => respond(row, true)}>${confirmSwitch === inviteKey(row) ? t('确认切换同盟') : t('加入')}<//>
      <${Button} size="sm" variant="ghost" disabled=${busy} onClick=${() => respond(row, false)}>${t('忽略')}<//>
    <//>`)}
  </div>`;
}

function InviteInbox({ onClose }) {
  const state = useFriendLists();
  const invites = state.data?.invites;
  return html`<${Modal} open=${true} title=${t('模拟邀约')} width="7.6rem" onClose=${onClose}>
    ${!state.data ? html`<${FriendLoadState} ...${state} onClose=${onClose} loginHint=${t('请登录后查看好友邀请。')} />`
      : invites?.length ? html`<${InviteRows} invites=${invites} onJoin=${onClose} />`
      : html`<p class="frd__empty">${t('暂无好友邀请。')}</p>`}
  <//>`;
}

const friendButton = (label, onClick, variant = 'ghost', disabled = false) => html`<${Button}
  size="sm" variant=${variant} onClick=${onClick} disabled=${disabled}>${label}<//>`;
const friendEmpty = (label) => html`<p class="frd__empty" role="status">${label}</p>`;

function useFriendMutation() {
  const [busy, setBusy] = useState(null);
  const pending = useRef(false);
  const submit = async (key, request, onSuccess, onError = friendError) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(key);
    try {
      await writeFriends(request);
      onSuccess?.();
    } catch (error) {
      if (['ALREADY_FRIENDS', 'ALREADY_REQUESTED', 'NO_REQUEST'].includes(error?.code)) {
        void refreshFriends({ force: true });
      }
      toast(onError(error), 'error');
    } finally {
      pending.current = false;
      setBusy(null);
    }
  };
  return { busy, submit };
}

function FriendManager({ me, lists, initialTab, onClose }) {
  const [tab, setTab] = useState(initialTab);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null);
  const [searching, setSearching] = useState(false);
  const searchVersion = useRef(0);
  const searchPending = useRef(false);
  const [qq, setQQ] = useState('');
  const [armed, setArmed] = useState(null);
  const { busy, submit } = useFriendMutation();

  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(null), 4000);
    return () => clearTimeout(timer);
  }, [armed]);

  const act = (action, id, direction = undefined) => {
    setArmed(null);
    return submit(id, () => friendAction(action, id, direction), () => {
      if (action === 'request') toast(t('好友申请已发送'), 'success');
    });
  };
  const confirm = (action, id) => {
    const key = action + ':' + id;
    if (armed === key) return act(action, id);
    setArmed(key);
  };
  const updateQuery = (value) => {
    searchVersion.current++;
    searchPending.current = false;
    setQuery(value);
    setFound(null);
    setSearching(false);
  };
  const search = async (event) => {
    event.preventDefault();
    if (!query.trim() || searchPending.current) return;
    searchPending.current = true;
    const version = ++searchVersion.current;
    setSearching(true);
    setFound(null);
    try {
      const results = await searchPlayers(query);
      if (searchVersion.current === version) setFound(results);
    } catch {
      if (searchVersion.current === version) toast(t('搜索失败，请稍后再试。'), 'error');
    } finally {
      if (searchVersion.current === version) {
        searchPending.current = false;
        setSearching(false);
      }
    }
  };
  const addByQQ = (event) => {
    event.preventDefault();
    const value = qq.trim();
    if (!value) return;
    return submit('qq', () => requestByQQ(value), () => {
      setQQ('');
      toast(t('好友申请已发送'), 'success');
    }, (error) => error?.code === 'ACCOUNT_NOT_FOUND' ? t('没有找到这个 QQ 号对应的账号。') : friendError(error));
  };
  const resultAction = (p) => {
    if (p.id === me.id) return t('这是你自己');
    if (lists.friends.some((row) => row.id === p.id)) return t('已是好友');
    if (lists.blocked.some((row) => row.id === p.id)) return t('已在黑名单');
    if (lists.incoming.some((row) => row.id === p.id)) return friendButton(t('接受'), () => act('accept', p.id), 'primary', !!busy);
    if (lists.outgoing.some((row) => row.id === p.id)) return t('已申请');
    return friendButton(t('加好友'), () => act('request', p.id), 'primary', !!busy);
  };
  const tabs = [
    ['list', t('好友'), lists.friends.length],
    ['req', t('申请'), lists.incoming.length + lists.outgoing.length],
    ['block', t('黑名单'), lists.blocked.length],
  ];
  const selectTab = (key) => {
    if (tab === key) return;
    setArmed(null);
    setTab(key);
    if (key === 'req') void refreshFriends();
  };
  return html`<div class="frd">
    <div class="frd__me">${t('我的好友编号')} <b>${me.name}#${me.tag}</b>
      <span style=${{ marginLeft: 'auto' }}><${Glyph} d=${THUMB} /> ${lists.likes}</span></div>
    ${lists.invites?.length ? html`<${InviteRows} invites=${lists.invites} onJoin=${onClose} />` : null}
    <div class="frd__tabs">
      ${tabs.map(([key, label, count]) => html`<button type="button" key=${key} aria-pressed=${tab === key}
        class=${'frd__tab' + (tab === key ? ' is-on' : '')} onClick=${() => selectTab(key)}>${label} ${count}</button>`)}
    </div>
    ${tab === 'list' ? html`
      <form class="frd__search" onSubmit=${search}>
        <input class="frd__input" value=${query} placeholder=${t('输入部分名字或编号搜索玩家')}
          aria-label=${t('输入部分名字或编号搜索玩家')} maxlength="64" onInput=${(e) => updateQuery(e.currentTarget.value)} />
        <${Button} type="submit" size="sm" variant="secondary" disabled=${searching || !query.trim()}>
          ${searching ? t('搜索中…') : t('搜索')}
        <//>
      </form>
      <form class="frd__search" onSubmit=${addByQQ}>
        <input class="frd__input" value=${qq} placeholder=${t('通过 QQ 号加好友')}
          aria-label=${t('通过 QQ 号加好友')} maxlength="20" inputmode="numeric" disabled=${busy === 'qq'}
          onInput=${(e) => setQQ(e.currentTarget.value)} />
        <${Button} type="submit" size="sm" variant="secondary" disabled=${!!busy || !qq.trim()}>
          ${busy === 'qq' ? t('添加中…') : t('添加')}
        <//>
      </form>
      ${found ? html`<div class="frd__list">
        ${found.length ? found.map((p) => html`<${Person} key=${p.id} p=${p}><span class="frd__tag">${resultAction(p)}</span><//>`)
          : friendEmpty(t('没有找到玩家。'))}
      </div>` : null}
      ${lists.friends.length ? html`<div class="frd__list">${lists.friends.map((p) => html`<${Person} key=${p.id} p=${p}>
        ${friendButton(armed === 'remove:' + p.id ? t('确认删除') : t('删除'), () => confirm('remove', p.id), 'ghost', !!busy)}
        ${friendButton(armed === 'block:' + p.id ? t('确认拉黑') : t('拉黑'), () => confirm('block', p.id), 'ghost', !!busy || p.gone)}
      <//>`)}</div>` : friendEmpty(t('还没有好友：搜索对方的部分名字或编号，或在结算界面给队友点「加好友」。'))}
    ` : null}
    ${tab === 'req' ? html`
      ${!lists.incoming.length && !lists.outgoing.length ? friendEmpty(t('没有待处理的申请。')) : null}
      ${lists.incoming.length ? html`<h3 class="frd__section">${t('收到的申请')}</h3>
        <div class="frd__list">${lists.incoming.map((p) => html`<${Person} key=${p.id} p=${p}>
          ${friendButton(t('接受'), () => act('accept', p.id), 'primary', !!busy || p.gone)}
          ${friendButton(t('拒绝'), () => act('decline', p.id, 'incoming'), 'ghost', !!busy)}
        <//>`)}</div>` : null}
      ${lists.outgoing.length ? html`<h3 class="frd__section">${t('发出的申请')}</h3>
        <div class="frd__list">${lists.outgoing.map((p) => html`<${Person} key=${p.id} p=${p}>
          ${friendButton(t('撤回'), () => act('decline', p.id, 'outgoing'), 'ghost', !!busy)}
        <//>`)}</div>` : null}
    ` : null}
    ${tab === 'block' ? (lists.blocked.length ? html`<div class="frd__list">${lists.blocked.map((p) => html`<${Person} key=${p.id} p=${p}>
      ${friendButton(t('移出黑名单'), () => act('unblock', p.id), 'ghost', !!busy)}
    <//>`)}</div>` : friendEmpty(t('黑名单为空'))) : null}
  </div>`;
}

function InvitationPicker({ lists, code }) {
  const [query, setQuery] = useState('');
  const [sent, setSent] = useState({});
  const { busy, submit } = useFriendMutation();
  const filter = query.normalize('NFKC').trim().toLowerCase();
  const friends = lists.friends.filter((p) => !p.gone && `${p.name}#${p.tag}`.normalize('NFKC').toLowerCase().includes(filter))
    .sort((a, b) => Number(!!b.online) - Number(!!a.online));
  const send = (person) => {
    if (store.get().room?.code !== code) {
      toast(t('你不在房间中'), 'error');
      return;
    }
    return submit(person.id, () => inviteFriend(person.id, code), () => {
      setSent((previous) => ({ ...previous, [person.id]: true }));
      toast(t('已邀请 {name}', { name: person.name || '' }), 'success');
    });
  };
  return html`<div class="frd">
    <div class="frd__me">${t('同盟密钥')} <b>${code}</b></div>
    <input class="frd__input" type="search" value=${query} placeholder=${t('筛选好友')} aria-label=${t('筛选好友')}
      maxlength="64" onInput=${(event) => setQuery(event.currentTarget.value)} />
    ${friends.length ? html`<div class="frd__list">${friends.map((p) => html`<${Person} key=${p.id} p=${p}>
      ${friendButton(sent[p.id] ? t('再次邀请') : t('邀请'), () => send(p), sent[p.id] ? 'ghost' : 'primary', !!busy)}
    <//>`)}</div>` : friendEmpty(filter ? t('没有找到玩家。') : t('暂无可邀请的好友。'))}
  </div>`;
}

function FriendsPanel({ onClose, initialTab = 'list', inviteCode = null }) {
  const state = useFriendLists();
  return html`<${Modal} open=${true} title=${inviteCode ? t('邀请好友') : t('好友')} micro="FRIENDS" width="7.6rem" onClose=${onClose}>
    ${!state.data ? html`<${FriendLoadState} ...${state} onClose=${onClose} />`
      : inviteCode ? html`<${InvitationPicker} key=${state.me.id} lists=${state.data} code=${inviteCode} />`
      : html`<${FriendManager} key=${state.me.id} me=${state.me} lists=${state.data} initialTab=${initialTab} onClose=${onClose} />`}
  <//>`;
}

let host = null;
let dialogId = 0;
/** Open the 好友 panel ('list' | 'req' | 'block') or the 模拟邀约 inbox. */
export function openFriends(tab = 'list', { code = null } = {}) {
  ensureStyle();
  closeInvitePopup();
  if (!host) { host = document.createElement('div'); host.className = 'friends-host'; document.body.appendChild(host); }
  const id = ++dialogId;
  const close = () => { if (id === dialogId) closeFriends(); };
  friendsStore.set({ open: true, tab });
  render(tab === 'inbox' ? html`<${InviteInbox} onClose=${close} />`
    : html`<${FriendsPanel} key=${tab + ':' + (code || '')} initialTab=${tab} inviteCode=${code} onClose=${close} />`, host);
}
openFriends.unavailable = false;

export const closeFriends = () => {
  dialogId++;
  if (host) render(null, host);
  friendsStore.set({ open: false });
};

/** The hub's 好友 tile shows the online count and pending actions. */
export function FriendsTile() {
  const { me } = useCurrentAccount();
  const id = me?.id;
  const data = useStore((s) => s.accountId === id ? s.data : null, Object.is, friendsStore);
  useEffect(() => { ensureStyle(); if (id) void refreshFriends(); }, [id]);
  const count = data ? data.friends.length : 0;
  const online = data ? data.friends.filter((row) => row.online).length : 0;
  const pending = (data?.invites?.length || 0) + (data?.incoming?.length || 0);
  return html`<button type="button" class="frd-tile" onClick=${() => openFriends(data?.incoming.length ? 'req' : 'list')}>
    <span class="frd-tile__ico"><${Icon} name="users" /></span>
    <span><span class="frd-tile__name">${t('好友')}</span> <span class="frd-tile__on">${online} ${t('在线')}</span>
      <br /><${MicroLabel}>FRIENDS<//></span>
    <span style=${{ marginLeft: 'auto' }} class="num">${pending ? html`<b class="frd-tile__inv">+${pending}</b>` : count}</span>
  </button>`;
}

/** Kept for the shim's contract (nothing mounts it: openFriends renders its own host). */
export function FriendsHost() { return null; }


/** 收到好友邀请时的弹窗 (2026-10-29): name, room code, 加入 / 忽略. One at a time; never during a live match. */
function InvitePopup({ invite, onClose }) {
  return html`<${Modal} open=${true} title=${t('好友邀请')} micro="INVITE" width="7.6rem" onClose=${onClose}>
    <${InviteRows} invites=${[invite]} onJoin=${onClose} onIgnore=${onClose} />
  <//>`;
}

let poller = null;
let popupHost = null;
const seenInvites = new Set();

function closeInvitePopup() {
  if (!popupHost) return;
  render(null, popupHost);
  popupHost.remove();
  popupHost = null;
}

/** Socket notifications arrive immediately. The poll recovers missed invites while the lobby or room is visible. */
export function startFriends({ intervalMs = 60000, idleMs = 120000 } = {}) {
  if (poller) return poller;
  // 推送为主 (2026-10-29): the server sends `friends.invite` the moment an invite is created, so the poll below is only
  // a fallback (a missed frame, a socket that was reconnecting) — 60 s is plenty and the traffic is negligible.
  const unsubscribePush = net.on('friends.invite', (msg) => {
    if (!currentAccount() || !msg?.code || !msg.from?.id) return;
    const invite = { ...msg.from, code: msg.code, at: msg.at };
    const key = inviteKey(invite);
    if (seenInvites.has(key)) return;
    const data = friendsStore.get().data;
    if (data) friendsStore.set({ data: { ...data, invites: [invite, ...(data.invites || []).filter((row) => row.id !== invite.id)] } });
    const route = selectRoute(store.get());
    if (route === 'game' || route === 'title') return;
    seenInvites.add(key);
    showInvite(invite);
  });
  let stopped = false;
  let delay = 0;
  let timer = null;
  let ticking = false;
  const tick = async () => {
    if (globalThis.document?.hidden) return;
    const id = currentAccount()?.id;
    if (!id) return;
    const route = selectRoute(store.get());
    if (route === 'game') return;
    if (route === 'title') { delay = idleMs; return; }
    const startedAt = lastWrite;
    let invites;
    try { invites = await loadInvites(); delay = intervalMs; }
    catch (error) { delay = error?.status === 429 ? Math.max(idleMs, intervalMs) : idleMs; return; }
    if (stopped || currentAccount()?.id !== id || startedAt !== lastWrite || selectRoute(store.get()) !== route) return;
    const fresh = [];
    for (const row of invites) {
      const key = inviteKey(row);
      if (!seenInvites.has(key)) { seenInvites.add(key); fresh.push(row); }
    }
    // keep the store in step so the hub tile can show the pending count even when the popup is dismissed
    if (invites.length || friendsStore.get().data?.invites?.length) {
      const data = friendsStore.get().data;
      if (data && JSON.stringify(data.invites || []) !== JSON.stringify(invites)) friendsStore.set({ data: { ...data, invites } });
    }
    if (fresh.length) showInvite(fresh[0]);
  };
  const loop = async () => {
    if (stopped || ticking) return;
    ticking = true;
    try { await tick(); }
    finally {
      ticking = false;
      if (!stopped) timer = setTimeout(loop, Math.max(3000, delay || intervalMs));
    }
  };
  // Only a route CHANGE wakes the loop: the store ticks every second (clock / latency) and must not drive polling.
  let lastRoute = selectRoute(store.get());
  const wake = () => {
    const route = selectRoute(store.get());
    if (route === lastRoute) return;
    lastRoute = route;
    if (route === 'game' || route === 'title') {
      closeInvitePopup();
      if (friendsStore.get().open) closeFriends();
    }
    if (route === 'lobby' || route === 'room') {
      clearTimeout(timer);
      delay = intervalMs;
      void loop();
    }
  };
  let accountId = currentAccount()?.id;
  const unsubscribeAccount = onAccountChange(() => {
    const id = currentAccount()?.id;
    if (id === accountId) return;
    accountId = id;
    seenInvites.clear();
    lastWrite++;
    pendingWrite = Promise.resolve(null);
    friendsStore.set({ data: null, accountId: null });
    closeInvitePopup();
  });
  timer = setTimeout(loop, 1500);
  const unsubscribe = typeof store.subscribe === 'function' ? store.subscribe(wake) : null;
  poller = { stop: () => {
    stopped = true;
    clearTimeout(timer);
    unsubscribe?.();
    unsubscribePush();
    unsubscribeAccount();
    poller = null;
  } };
  return poller;
}

function showInvite(invite) {
  // Keep the notification visible while the player is using the inbox or another friends panel.
  toast(t('好友邀请：{name} 邀请你加入同盟 {code}', { name: invite.name || '', code: invite.code }), 'success');
  if (popupHost && !popupHost.isConnected) { popupHost = null; }   // a host from a previous screen
  if (popupHost || friendsStore.get().open) return;
  ensureStyle();
  popupHost = document.createElement('div');
  popupHost.className = 'friends-host';
  document.body.appendChild(popupHost);
  const currentHost = popupHost;
  const close = () => { if (popupHost === currentHost) closeInvitePopup(); };
  render(html`<${InvitePopup} invite=${invite} onClose=${close} />`, popupHost);
}

