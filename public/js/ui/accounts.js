// Player accounts (server-backed): the QQ login / registration the title screen shows, the account chip in the lobby and
// the #编号 after a player's name.
//
//   * The records live on the server (server/accounts.js, /api/account/*): one QQ number per account, names may repeat,
//     and every account gets a four-digit 编号 (名字#编号). The browser keeps only the public projection (id, name, tag,
//     QQ) as a cache so the lobby can draw at once. The avatar is the account's QQ picture, served by this server at
//     /api/avatar/<id> (http/avatar.js) — so it is the same picture on every device and the other players see it too
//     (a room seat carries the account's tag/avatar; see `accountOf`).
//   * `AuthForm` is the 登录 / 注册 panel of screens/title.js; the same form opens in the account dialog for a guest.
//   * A guest (no account) is the previous behaviour: only a nickname, no #编号, no account records.
//
// The exports other modules rely on: currentAccount, onAccountChange, refreshAccount, logoutAccount, timeoutSignal,
// useCurrentAccount, accountOf, useAccount, AccountTag, decorateChatName, openAccountPanel, AccountMeChip, startAccounts.
import { html, AvatarFrame, MicroLabel, Icon, Modal, Button, TextField } from './components.js';
import { useEffect, useState } from '../../vendor/hooks.module.js';
import { render } from '../../vendor/preact.module.js';
import { store } from '../store.js';
import { net, identity } from '../net.js';
import { recoverImageError } from '../image.js';
import { toast } from './toasts.js';
import { t, N_ } from '../../../shared/i18n.js';
import { NAME_CARDS, NAME_STYLES, nameCardOf, nameStyleOf } from '../../../shared/cosmetics.js';

/** Accounts are server-backed now (kept for modules that ask whether this is the local stand-in). */
export const LOCAL_ACCOUNT = false;

/** Names of the four-digit tags and the login contract (the server is the authority; these only word the panel). */
export const PASSWORD_MIN = 6;
export const PASSWORD_MAX = 64;
export const NAME_MAX = 12;

const CACHE_KEY = 'sp.pref.acctCache';

const listeners = new Set();

/** The client-side texts of the server's error codes (`code` of server/accounts.js). */
export const ACCOUNT_ERRORS = {
  INVALID_NAME: N_('用户名需要 1–12 个字'),
  NAME_BLOCKED: N_('这个用户名不可用，请换一个'),
  INVALID_QQ: N_('请输入有效的 QQ 号（5–12 位数字）'),
  QQ_TAKEN: N_('这个 QQ 号已经注册过了'),
  WEAK_PASSWORD: N_('密码需要 {n}–{m} 位', { n: PASSWORD_MIN, m: PASSWORD_MAX }),
  NAME_FULL: N_('这个名字的四位编号已用尽，请换一个用户名'),
  BAD_CREDENTIALS: N_('QQ 号 / 名字#编号 或密码不正确'),
  // Same text as ERR_TEXT.ACCOUNT_BANNED (shared/constants.js): one msgid, so the connection banner and this panel share
  // its translations.
  BANNED: N_('该账号已被管理员封禁，如有疑问请联系服务器管理员'),
  RATE_LIMITED: N_('尝试次数过多，请稍后再试'),
  BODY_TOO_LARGE: N_('输入内容过长'),
  NOT_FOUND: N_('账号服务暂时不可用'),
  ACCOUNT_SERVICE_OFF: N_('本服没有开启账号服务'),
  NETWORK: N_('无法连接服务器，请稍后再试'),
  PASSWORD_MISMATCH: N_('两次输入的密码不一致'),
  INTERNAL: N_('服务器出错了，请稍后再试'),
};

/** An /api/account/* refusal (`code` is one of ACCOUNT_ERRORS, or what the server sent). */
export class AccountError extends Error {
  constructor(code, status = 0) {
    super(code);
    this.name = 'AccountError';
    this.code = code;
    this.status = status;
  }
}

/** The text of an account error, translated. */
export function accountErrorText(code) {
  return t(ACCOUNT_ERRORS[code] || ACCOUNT_ERRORS.INTERNAL, { n: PASSWORD_MIN, m: PASSWORD_MAX });
}

// ---- the account this browser is logged in as ---------------------------------------------------------------
/** @type {{ account: any | null, matchHistory: boolean, loaded: boolean, loading: Promise<any> | null }} */
const session = { account: null, matchHistory: false, loaded: false, loading: null };

const readJSON = (storage, key) => { try { const v = JSON.parse(storage.getItem(key) || 'null'); return v && typeof v === 'object' ? v : null; } catch { return null; } };
const writeJSON = (storage, key, value) => { try { storage.setItem(key, JSON.stringify(value)); } catch { /* private mode / quota */ } };

// The cached projection: the lobby shows the name and tag before /api/account/me answers.
try {
  const cache = readJSON(localStorage, CACHE_KEY);
  if (cache && typeof cache.id === 'string' && typeof cache.name === 'string') session.account = cache;
} catch { /* no storage: the answer still arrives */ }

function emit() { for (const fn of listeners) { try { fn(); } catch { /* a listener's own problem */ } } }

/** Same-origin URL of an account's QQ avatar (server/http/avatar.js proxies it; the QQ number stays server-side). */
function avatarPath(id) { return typeof id === 'string' && id ? `/api/avatar/${encodeURIComponent(id)}` : null; }

function setSession(account, matchHistory = false) {
  session.account = account && typeof account === 'object' && account.id ? account : null;
  session.matchHistory = matchHistory === true;
  session.loaded = true;
  writeJSON(localStorage, CACHE_KEY, session.account);
  emit();
}

/** The current account as the UI wants it ({ id, name, tag, avatar, card, qq, local:false }), or null for a guest. */
export function currentAccount() {
  const a = session.account;
  if (!a) return null;
  return { id: a.id, name: a.name, tag: a.tag, qq: a.qq ?? null, avatar: avatarPath(a.id), card: null, local: false,
    // 名片 / 名字外观 (P2): ids the server stores; the UI resolves them through shared/cosmetics.js
    namecardId: a.namecardId ?? 'default', nameStyleId: a.nameStyleId ?? 'default' };
}

/** True once /api/account/me has answered (or the cached copy is all there is). */
export const accountLoaded = () => session.loaded;export function onAccountChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export const matchHistoryAvailable = () => session.matchHistory;

/** One JSON call to /api/account/*; resolves to the body, throws AccountError. */
async function accountRequest(path, body) {
  const init = {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
  let response;
  try { response = await fetch(`/api/account/${path}`, init); }
  catch { throw new AccountError('NETWORK', 0); }
  let data = null;
  try { data = await response.json(); } catch { /* an HTML error page (proxy, captive portal) */ }
  if (!response.ok || !data || data.ok !== true) {
    const code = typeof data?.code === 'string' && data.code ? data.code
      : response.status === 429 ? 'RATE_LIMITED' : response.status === 404 ? 'ACCOUNT_SERVICE_OFF' : 'INTERNAL';
    throw new AccountError(code, response.status);
  }
  return data;
}

/**
 * Ask the server who this browser is (the session cookie decides). Called at boot and after a login/logout.
 * @returns {Promise<object | null>} the public account, or null for a guest
 */
export function refreshAccount() {
  if (session.loading) return session.loading;
  session.loading = (async () => {
    try {
      const data = await accountRequest('me');
      setSession(data.account, data.matchHistory);
      return data.account;
    } catch (error) {
      // An unreachable server keeps the cached copy (a guest stays a guest); the next refresh answers again.
      session.loaded = true;
      if (error instanceof AccountError && error.code === 'ACCOUNT_SERVICE_OFF') setSession(null);
      else emit();
      return session.account;
    } finally {
      session.loading = null;
    }
  })();
  return session.loading;
}

/**
 * The account is read from the HttpOnly cookie when a WebSocket is upgraded (server/index.js identifyAccount), so a
 * login or logout only reaches the room after a fresh socket. The POST /api/account/* answer has already settled.
 */
function rebindSocket() {
  try { net.reconnectNow(); } catch { /* offline: the next connect reads the cookie anyway */ }
}

/** Log in with a QQ number or 名字#编号. @returns {Promise<object>} the public account */
export async function loginAccount(identifier, password) {
  const data = await accountRequest('login', { identifier, password });
  setSession(data.account, data.matchHistory);
  rebindSocket();
  return data.account;
}

/** Register (name may repeat; the server assigns 名字#编号). @returns {Promise<object>} the public account */
export async function registerAccount({ name, qq, password }) {
  const data = await accountRequest('register', { name, qq, password });
  setSession(data.account, data.matchHistory);
  rebindSocket();
  return data.account;
}

/** 名片 / 名字外观 (P2, 2026-10-29): ids from shared/cosmetics.js; the server refuses an id it does not know. */
export async function saveCosmetics(patch) {
  const data = await accountRequest('cosmetics', patch);
  setSession(data.account, data.matchHistory);
  rebindSocket();
  return data.account;
}

/** 修改昵称 (P1, 2026-10-29): the display name only — the four-digit tag is the server's. */
export async function renameAccount(name) {
  const data = await accountRequest('rename', { name });
  setSession(data.account, data.matchHistory);
  return data.account;
}

/** 修改密码 (P1): the current password is checked server-side; every older session is orphaned (a fresh cookie comes back). */
export async function changeAccountPassword({ current, next }) {
  const data = await accountRequest('password', { current, next });
  setSession(data.account, data.matchHistory);
  rebindSocket();
  return data.account;
}

/** Forget this browser's login (the cookie is cleared server-side too). */
export async function logoutAccount() {
  try { await accountRequest('logout', {}); } catch { /* clearing locally is enough */ }
  setSession(null);
  rebindSocket();
  await refreshAccount();
}

/** A fetch timeout signal (some modules import it from here). */
export function timeoutSignal(ms) { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; }

/** Preact: { me, loaded } — `me` is null for a guest. */
export function useCurrentAccount() {
  const [state, setState] = useState(() => ({ me: currentAccount(), loaded: session.loaded }));
  useEffect(() => {
    const update = () => setState({ me: currentAccount(), loaded: session.loaded });
    listeners.add(update);
    const off = store.subscribe ? store.subscribe(update) : null;
    return () => { listeners.delete(update); if (typeof off === 'function') off(); };
  }, []);
  return state;
}

const isMe = (playerId) => !!playerId && playerId === store.get().me?.playerId;

/**
 * A player's account as the room state published it (登录后): `room.state` seats/spectators carry the account's
 * four-digit 编号 and avatar path, so the other players see the same picture and tag. Only the fields the seat holds
 * are filled — the account id (and QQ number) never leaves the server.
 * @param {string | null | undefined} playerId
 */
function peerAccount(playerId) {
  if (!playerId) return null;
  const room = store.get().room;
  if (!room) return null;
  const seats = Array.isArray(room.seats) ? room.seats : [];
  const spectators = Array.isArray(room.spectators) ? room.spectators : [];
  const found = seats.find((s) => s && s.playerId === playerId) || spectators.find((s) => s && s.playerId === playerId);
  if (!found || (!found.tag && !found.avatar)) return null;
  return { id: null, name: found.name, tag: found.tag || null, qq: null, avatar: found.avatar || null, card: null, local: false,
    namecardId: found.namecardId ?? 'default', nameStyleId: found.nameStyleId ?? 'default' };
}

/** A player's account: this browser's own login, or what the room published about a teammate (null for a guest). */
export function accountOf(playerId) { return isMe(playerId) ? currentAccount() : peerAccount(playerId); }
export function useAccount(playerId) {
  const { me } = useCurrentAccount();
  return isMe(playerId) ? me : peerAccount(playerId);
}
/** The small "#1234" after a name when that player has an account. */
export function AccountTag({ playerId }) {
  const info = useAccount(playerId);
  return info ? html`<span class="acct-tag" title=${t('{name}#{tag}', { name: info.name, tag: info.tag })}>#${info.tag}</span>` : null;
}
/** Plain DOM (chats): the #编号 after this browser's own name. */
export function decorateChatName(element, playerId) {
  const info = accountOf(playerId);
  if (element && info && !element.querySelector('.acct-tag')) {
    const tag = document.createElement('span'); tag.className = 'acct-tag'; tag.textContent = `#${info.tag}`; element.append(tag);
  }
  return element;
}

// ---- 登录 / 注册 --------------------------------------------------------------------------------------------

/**
 * The 登录 / 注册 panel (the title screen's console, and the account dialog for a guest).
 * @param {{ onDone?: (account: object) => any, autoFocus?: boolean }} props
 *   onDone: called with the public account after a login/registration. No guest entry (removed 2026-10-29: an account is
 *   required to play, so the title screen only offers 登录 / 注册).
 */
export function AuthForm({ onDone = null, autoFocus = true }) {
  const [tab, setTab] = useState('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // login
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  // registration
  const [name, setName] = useState('');
  const [qq, setQQ] = useState('');
  const [pass1, setPass1] = useState('');
  const [pass2, setPass2] = useState('');
  const change = (setter) => (value) => { setError(null); setter(value); };

  const finish = async (account) => {
    if (onDone) await onDone(account);
  };
  const submit = async (fn) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await fn(); }
    catch (err) {
      setError(err instanceof AccountError ? accountErrorText(err.code) : t(ACCOUNT_ERRORS.INTERNAL));
    } finally { setBusy(false); }
  };

  const login = () => {
    if (!identifier.trim()) { setError(t('请输入 QQ 号或名字#编号')); return; }
    if (!password) { setError(t('请输入密码')); return; }
    submit(async () => finish(await loginAccount(identifier, password)));
  };
  const register = () => {
    const chars = [...name];
    if (!chars.length) { setError(t('请输入用户名')); return; }
    if (chars.length > NAME_MAX) { setError(t('用户名需要 1–12 个字')); return; }
    if (!/^[1-9]\d{4,11}$/.test(qq.trim())) { setError(t(ACCOUNT_ERRORS.INVALID_QQ)); return; }
    const passChars = [...pass1];
    if (passChars.length < PASSWORD_MIN || passChars.length > PASSWORD_MAX) { setError(accountErrorText('WEAK_PASSWORD')); return; }
    if (pass1 !== pass2) { setError(t(ACCOUNT_ERRORS.PASSWORD_MISMATCH)); return; }
    submit(async () => finish(await registerAccount({ name, qq: qq.trim(), password: pass1 })));
  };
  const forgot = () => {
    toast(t('账号由 QQ 号注册；忘记密码请联系服务器管理员重置密码。'), 'info');
  };

  return html`<div class="auth">
    <div class="auth__tabs" role="tablist" aria-label=${t('登录或注册')}>
      <button type="button" role="tab" aria-selected=${tab === 'login'} class=${`auth__tab${tab === 'login' ? ' is-active' : ''}`}
        onClick=${() => { setTab('login'); setError(null); }}>${t('登录')}</button>
      <button type="button" role="tab" aria-selected=${tab === 'register'} class=${`auth__tab${tab === 'register' ? ' is-active' : ''}`}
        onClick=${() => { setTab('register'); setError(null); }}>${t('注册')}</button>
    </div>
    ${tab === 'login' ? html`<div class="auth__form" role="tabpanel">
      <${TextField} label=${t('QQ 号 或 名字#编号')} value=${identifier} maxLength=${64} autocomplete="username"
        placeholder=${t('例如 12345678 或 博士#1234')} autoFocus=${autoFocus} onInput=${change(setIdentifier)} onEnter=${login} />
      <${TextField} label=${t('密码')} value=${password} maxLength=${PASSWORD_MAX} type="password" autocomplete="current-password"
        onInput=${change(setPassword)} onEnter=${login} />
      <${Button} variant="secondary" size="xl" block=${true} class="auth__submit" disabled=${busy} onClick=${login}>
        ${busy ? t('登录中…') : t('登录')}<//>
      <button type="button" class="auth__link" onClick=${forgot}>${t('忘记密码?')}</button>
    </div>` : html`<div class="auth__form" role="tabpanel">
      <${TextField} label=${t('用户名（最多 12 字，可与别人重名，即游戏内名字）')} value=${name} maxLength=${NAME_MAX}
        autoFocus=${autoFocus} onInput=${change(setName)} onEnter=${register} />
      <${TextField} label=${t('QQ 号（用于找回账号，一个 QQ 只能注册一个）')} value=${qq} maxLength=${12} inputMode="numeric"
        onInput=${change((v) => setQQ(v.replace(/[^\d]/g, '')))} onEnter=${register} />
      <${TextField} label=${t('密码（6–64 位）')} value=${pass1} maxLength=${PASSWORD_MAX} type="password" autocomplete="new-password"
        onInput=${change(setPass1)} onEnter=${register} />
      <${TextField} label=${t('再次输入密码')} value=${pass2} maxLength=${PASSWORD_MAX} type="password" autocomplete="new-password"
        onInput=${change(setPass2)} onEnter=${register} />
      <p class="auth__note">${t('系统会给你的名字分配一个四位编号，例如 博士#1234；以后用 QQ 号或“名字#编号”登录。')}</p>
      <${Button} variant="secondary" size="xl" block=${true} class="auth__submit" disabled=${busy} onClick=${register}>
        ${busy ? t('注册中…') : t('注册并登录')}<//>
    </div>`}
    ${error ? html`<p class="auth__error" role="alert">${error}</p>` : null}
  </div>`;
}

// ---- the panel (opened from the lobby's top-right chip) ---------------------------------------------------------------
function ensureStyle() {
  if (document.getElementById('local-acct-style')) return;
  const st = document.createElement('style');
  st.id = 'local-acct-style';
  st.textContent = `.acct-tag{margin-left:.06em;font-size:.8em;font-weight:600;opacity:.62;letter-spacing:.02em}
.lacct{display:flex;flex-direction:column;gap:.16rem;min-width:min(5.6rem,86vw)}
.lacct__who{display:flex;align-items:center;gap:.16rem}
.lacct__pic{width:.9rem;height:.9rem;flex:none;display:grid;place-items:center;overflow:hidden;border:2px solid var(--mint-700,#2b7);background:#101614;font-size:.4rem;font-weight:900}
.lacct__pic img{width:100%;height:100%;object-fit:cover}
.lacct__name{font-size:.3rem;font-weight:900}
.lacct__note{margin:0;font-size:.17rem;line-height:1.5;opacity:.72}
.lacct__btns{display:flex;flex-wrap:wrap;gap:.1rem}
.lacct__edit{display:flex;flex-direction:column;gap:.06rem;padding:.14rem;border:1px solid var(--line-2,#243)}
.lacct__label{margin-top:.08rem;font-size:.15rem;opacity:.78}
.lacct__row{display:flex;gap:.08rem;align-items:center}
.lacct__input{flex:1 1 auto;min-width:0;height:max(.36rem,28px);padding:0 .1rem;font:inherit;font-size:.17rem;
  color:var(--text-hi,#e7f5ef);background:rgba(0,0,0,.35);border:1px solid var(--line-2,#243)}
.lacct__input:focus{outline:none;border-color:var(--mint-500,#39d9a8)}
.lacct__err{margin:.06rem 0 0;font-size:.15rem;color:#ff8f7a}
.lacct__card{position:relative;display:flex;align-items:center;gap:.16rem;padding:.14rem;border:1px solid var(--line-2,#243);
  background:linear-gradient(135deg,#101614,#1b2723);background-size:cover;background-position:center}
.lacct__card::after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,rgba(4,8,7,.82) 40%,rgba(4,8,7,.25));pointer-events:none}
.lacct__card>*{position:relative;z-index:1}
.lacct__id{display:flex;flex-direction:column;gap:.04rem;min-width:0}
.lacct__qq{font-size:.17rem;opacity:.8}
.lacct__grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.1rem}
.lacct__grid > *{width:100%}
.lacct__grid .is-on{border-color:var(--mint-500,#39d9a8);color:var(--mint-400,#5df0c6)}
@media (max-width:560px){.lacct__grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
.lcos{display:flex;flex-direction:column;gap:.12rem;width:100%;min-width:0;padding:0 .06rem}
.lcos__grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(1.6rem,28vw),1fr));gap:.12rem;max-height:4.2rem;overflow-y:auto;overflow-x:hidden}
.lcos__tile{position:relative;display:flex;flex-direction:column;gap:.05rem;padding:.06rem;font:inherit;
  color:var(--text-md,#c9ded6);background:none;border:1px solid transparent;cursor:pointer;text-align:left}
.lcos__tile.is-on{border-color:var(--mint-500,#39d9a8);background:rgba(57,217,168,.08)}
.lcos__art{display:block;width:100%;height:.72rem;border:1px solid var(--line-2,#243);background:linear-gradient(135deg,#101614,#1b2723)}
.lcos__art img{width:100%;height:100%;object-fit:cover}
.lcos__name{font-size:.15rem;overflow-wrap:anywhere}
.lcos__on{position:absolute;right:.06rem;bottom:.28rem;padding:0 .06rem;font-size:.12rem;color:#08221b;background:var(--mint-400,#5df0c6)}`;
  document.head.appendChild(st);
}
/** A readable message for the two new account actions (the server's codes are stable). */
function explainAccountError(error) {
  const code = error instanceof AccountError ? error.code : 'INTERNAL';
  return {
    INVALID_NAME: t('昵称不能为空，且不能包含特殊控制字符。'),
    NAME_FULL: t('这个名字的编号已经用完了，换一个名字试试。'),
    WEAK_PASSWORD: t('新密码至少 6 位。'),
    BAD_PASSWORD: t('当前密码不正确。'),
    AUTH_REQUIRED: t('登录已过期，请重新登录。'),
    RATE_LIMITED: t('操作太频繁，请稍后再试。'),
  }[code] || t('保存失败，请稍后再试。');
}

let host = null;
function AccountPanel({ onStats, onClose }) {
  const { me } = useCurrentAccount();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [nameDraft, setNameDraft] = useState(me?.name || '');
  const [pwd, setPwd] = useState({ current: '', next: '' });
  const [form, setForm] = useState(null);   // null | 'name' | 'pass' — the screenshot shows buttons first, forms on demand
  if (!me) {
    return html`<${Modal} open=${true} title=${t('登录 / 注册')} micro="ACCOUNT" onClose=${onClose}>
      <${AuthForm} autoFocus=${false} onDone=${async () => { await refreshAccount(); }} />
    <//>`;
  }
  const signOut = async () => {
    setBusy(true);
    try {
      await logoutAccount();
    } catch { /* clearing the cookie locally is enough */ }
    onClose();
    // 退出登录 → 回到登录界面 (2026-10-29): the router remembers `session.entered` (net.js K_ENTERED) and would boot
    // straight back into the lobby; clearing it first is what makes the reload land on the title's login form.
    try { identity.setEntered(false); } catch { /* offline */ }
    try { globalThis.location?.reload?.(); } catch { /* no location in tests */ }
    setBusy(false);
  };
  const saveName = async () => {
    setBusy(true); setErr('');
    try {
      const next = await renameAccount(nameDraft);
      toast(t('昵称已改为 {name}', { name: next.name }), 'success');
    } catch (error) { setErr(explainAccountError(error)); }
    finally { setBusy(false); }
  };
  const savePassword = async () => {
    setBusy(true); setErr('');
    try {
      await changeAccountPassword({ current: pwd.current, next: pwd.next });
      setPwd({ current: '', next: '' });
      toast(t('密码已修改'), 'success');
    } catch (error) { setErr(explainAccountError(error)); }
    finally { setBusy(false); }
  };
  const card = nameCardOf(me.namecardId);
  // the panel's own name wears the 名字外观 too — the chip did, the panel did not (2026-10-29 report)
  const nameSkin = nameStyleOf(me.nameStyleId);
  return html`<${Modal} open=${true} title=${t('我的账号')} micro="ACCOUNT" onClose=${onClose}>
    <div class="lacct">
      <div class="lacct__card" style=${card.tint ? { backgroundImage: card.tint } : null}>
        <span class="lacct__pic">${me.avatar ? html`<img crossorigin="anonymous" src=${me.avatar} alt="" onError=${(event) => recoverImageError(event)} />` : [...me.name][0]}</span>
        <span class="lacct__id">
          <b class="lacct__name" style=${nameSkin.tint ? { backgroundImage: nameSkin.tint, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' } : null}>${me.name}<span class="acct-tag">#${me.tag}</span></b>
          <span class="lacct__qq">${t('QQ {qq}', { qq: me.qq || '—' })}</span>
        </span>
      </div>
      <div class="lacct__grid">
        <${Button} size="sm" variant="ghost" onClick=${() => { onClose(); openCosmeticPicker('card'); }}>${t('更换名片')}<//>
        <${Button} size="sm" variant="ghost" onClick=${() => { onClose(); openCosmeticPicker('style'); }}>${t('名字外观')}<//>
        <${Button} size="sm" variant="ghost" class=${form === 'name' ? 'is-on' : ''} onClick=${() => setForm(form === 'name' ? null : 'name')}>${t('修改昵称')}<//>
        <${Button} size="sm" variant="ghost" class=${form === 'pass' ? 'is-on' : ''} onClick=${() => setForm(form === 'pass' ? null : 'pass')}>${t('修改密码')}<//>
        <${Button} size="sm" variant="ghost" onClick=${signOut} disabled=${busy}>${t('退出登录')}<//>
      </div>
      ${form === 'name' ? html`<div class="lacct__edit">
        <label class="lacct__label" for="acct-name">${t('新昵称（1~12 字）')}</label>
        <div class="lacct__row">
          <input id="acct-name" class="lacct__input" value=${nameDraft} maxlength="12" autocomplete="off" onInput=${(e) => setNameDraft(e.currentTarget.value)} />
          <${Button} size="sm" variant="primary" onClick=${saveName} disabled=${busy || !nameDraft.trim() || nameDraft === me.name}>${t('保存昵称')}<//>
        </div></div>` : null}
      ${form === 'pass' ? html`<div class="lacct__edit">
        <label class="lacct__label" for="acct-pass">${t('当前密码')}</label>
        <input id="acct-pass" class="lacct__input" type="password" autocomplete="current-password" value=${pwd.current} onInput=${(e) => setPwd((p) => ({ ...p, current: e.currentTarget.value }))} />
        <label class="lacct__label" for="acct-pass2">${t('新密码（6~64 位）')}</label>
        <input id="acct-pass2" class="lacct__input" type="password" autocomplete="new-password" value=${pwd.next} onInput=${(e) => setPwd((p) => ({ ...p, next: e.currentTarget.value }))} />
        <div class="lacct__row"><${Button} size="sm" variant="primary" onClick=${savePassword} disabled=${busy || !pwd.current || !pwd.next}>${t('保存新密码')}<//></div></div>` : null}
      ${err ? html`<p class="lacct__err" role="alert">${err}</p>` : null}
      ${onStats ? html`<${Button} size="sm" variant="ghost" block=${true} icon="chart" onClick=${() => { onClose(); onStats(); }}>${t('统计数据')}<//>` : null}
    </div>
  <//>`;
}
/** Open the account dialog ({ onStats } adds the 统计数据 button); a guest gets the 登录 / 注册 form. */
export function openAccountPanel(opts = {}) {
  ensureStyle();
  if (!host) { host = document.createElement('div'); host.className = 'local-acct-host'; document.body.appendChild(host); }
  const close = () => render(null, host);
  render(html`<${AccountPanel} onStats=${opts.onStats} onClose=${close} />`, host);
}

/** The lobby's top-right chip: avatar + name #编号; a click opens the account dialog (with 统计数据). */
export function AccountMeChip({ player, onStats }) {
  const { me } = useCurrentAccount();
  useEffect(ensureStyle, []);
  const name = player?.name || me?.name || t('博士');
  const card = nameCardOf(me?.namecardId);
  const style = nameStyleOf(me?.nameStyleId);
  return html`<button type="button" class="me-chip me-chip--btn stats-entry" style=${card.tint ? { backgroundImage: card.tint } : null} onClick=${() => openAccountPanel({ onStats })}
    title=${me ? t('账号 · 统计数据') : t('登录 / 注册')} aria-label=${me ? t('账号') : t('登录 / 注册')}>
    <${AvatarFrame} size="sm" name=${name} seat=${0} self=${true} src=${me?.avatar || undefined} />
    <span class="me-chip__text"><span class="me-chip__name" style=${style.tint ? { backgroundImage: style.tint, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' } : null}>${name}${me ? html`<span class="acct-tag">#${me.tag}</span>` : null}</span>
      <${MicroLabel}>${t('账号')}<//></span>
    <${Icon} name="user" class="me-chip__stats" />
  </button>`;
}

/** Ask the server who this browser is, once at boot (the cached copy shows meanwhile). */
export function startAccounts() { refreshAccount().catch(() => {}); }

/** 名片 / 名字外观 picker (P2): a grid of the catalogue, the account's current choice marked 使用中. Art is a placeholder
/ gradient until the real images arrive — replacing them is one `art` field per catalogue entry, no UI change. */
let cosHost = null;
function CosmeticPicker({ kind, onClose }) {
  const { me } = useCurrentAccount();
  const list = kind === "card" ? NAME_CARDS : NAME_STYLES;
  const key = kind === "card" ? "namecardId" : "nameStyleId";
  const [pick, setPick] = useState(me?.[key] || list[0].id);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await saveCosmetics({ [key]: pick });
      toast(t("已保存"), "success");
      onClose();
    } catch { toast(t("保存失败，请稍后再试。"), "error"); }
    finally { setBusy(false); }
  };
  return html`<${Modal} open=${true} width="8rem" title=${kind === "card" ? t("更换名片") : t("名字外观")}
      micro=${kind === "card" ? "NAMECARD" : "NAME STYLE"} onClose=${onClose}>
    <div class="lcos">
      <p class="lacct__note">${t("现在显示的是占位图；素材到位后会自动替换，选择会记在账号上。")}</p>
      <div class="lcos__grid">
        ${list.map((entry) => html`<button type="button" key=${entry.id} class=${"lcos__tile" + (pick === entry.id ? " is-on" : "")} onClick=${() => setPick(entry.id)}>
          <span class="lcos__art" style=${entry.tint ? { background: entry.tint } : null}>${entry.art ? html`<img crossorigin="anonymous" src=${entry.art} alt="" onError=${(event) => recoverImageError(event)} />` : null}</span>
          <span class="lcos__name">${t(entry.name)}</span>
          ${pick === entry.id ? html`<b class="lcos__on">${t("使用中")}</b>` : null}
        </button>`)}
      </div>
      <div class="lacct__btns">
        <${Button} size="sm" variant="primary" onClick=${save} disabled=${busy || !pick}>${t("保存")}<//>
        <${Button} size="sm" variant="ghost" onClick=${onClose} disabled=${busy}>${t("关闭")}<//>
      </div>
    </div>
  <//>`;
}
/** Open the 名片 / 名字外观 picker ("card" | "style"). */
export function openCosmeticPicker(kind = "card") {
  ensureStyle();
  if (!cosHost) { cosHost = document.createElement("div"); cosHost.className = "local-acct-host"; document.body.appendChild(cosHost); }
  const close = () => render(null, cosHost);
  render(html`<${CosmeticPicker} kind=${kind} onClose=${close} />`, cosHost);
}

