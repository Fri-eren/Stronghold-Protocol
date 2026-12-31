// server/webadmin/app.js — the account console's page logic.
// (i18n-ignore-file: an operator console, Chinese only by design — docs/I18N.md)
//
// Plain script (no modules, no inline code: the site CSP allows scripts from this origin only). It talks to
// server/accountAdminWeb.js: the login cookie is HttpOnly, so this file never sees it; every mutating request carries
// the X-SP-Admin header the server demands, and a 401 always returns to the sign-in card.

'use strict';

const API = '/api/account-admin';
const PAGE_SIZE = 20;
/** How many audit entries the panel shows. */
const AUDIT_LIMIT = 30;

const ACTION_TEXT = {
  'account.ban': '封禁',
  'account.unban': '解封',
  'account.password': '重置密码',
  'account.delete': '删除账号',
  'announcement.update': '更新公告',
  'announcement.disable': '撤下公告',
  'player.kick': '踢出玩家',
  'player.ipban': '封禁 IP',
  'player.ipunban': '解除 IP 封禁',
  'admin.login': '网页登录',
  'admin.login.failed': '网页登录失败',
  'admin.logout': '退出登录',
};

const ERROR_TEXT = {
  BAD_TOKEN: '令牌不正确。',
  RATE_LIMITED: '尝试次数过多，请稍后再试。',
  UNAUTHORIZED: '登录已过期，请重新输入令牌。',
  CSRF_HEADER: '请求被拒绝（缺少管理请求头）。',
  ORIGIN_MISMATCH: '请求被拒绝（来源不合法）。',
  HTTPS_REQUIRED: '管理页必须通过 HTTPS 访问（或由反向代理转发 X-Forwarded-Proto: https）。',
  ACCOUNT_NOT_FOUND: '账号不存在，可能已被删除。',
  WEAK_PASSWORD: '密码需要 6–64 个字符。',
  INVALID_DAYS: '封禁天数不合法。',
  ACCOUNT_SERVICE_OFF: '服务端没有启用账号服务。',
  JSON_REQUIRED: '请求格式不正确。',
  SAVE_FAILED: '保存失败，操作没有生效，请检查服务端磁盘。',
  SERVER_DRAINING: '服务器正在关闭，稍后再试。',
  PAGE_UNAVAILABLE: '管理页文件缺失，请检查部署。',
  ANNOUNCEMENT_UNAVAILABLE: '服务端没有启用公告编辑。',
  ANNOUNCEMENT_SOURCE_READONLY: '当前公告来源由面板管理，这里只能查看。',
  ANNOUNCEMENT_READ_FAILED: '公告文件读取失败。',
  ANNOUNCEMENT_SAVE_FAILED: '公告保存失败，请检查服务端目录权限。',
  SCHEDULE_DOCUMENT: '当前公告是 announcements 日程格式，需要勾选覆盖后才能保存单条公告。',
  INVALID_ANNOUNCEMENT: '公告内容不合法。',
  EXPIRED: '到期时间必须晚于现在。',
  PLAYER_NOT_FOUND: '玩家已不在线。',
  PLAYER_SERVICE_OFF: '服务端没有启用在线玩家查询。',
  IP_BAN_SERVICE_OFF: '服务端没有启用 IP 封禁。',
  IP_UNAVAILABLE: '这个会话没有可用的 IP 地址。',
  INVALID_IP_BAN_DURATION: '封禁时长不合法。',
  IP_BAN_FULL: 'IP 封禁列表已满。',
  IP_BAN_NOT_FOUND: '这条 IP 封禁不存在或已过期。',
  IP_BAN_SAVE_FAILED: 'IP 封禁保存失败，请检查服务端磁盘。',
  IP_BAN_KEY_INVALID: 'IP 封禁键不合法。',
};

const $ = (id) => document.getElementById(id);
const state = { tab: 'accounts', query: '', offset: 0, total: 0, accounts: [], players: [], ipBans: [], expiresAt: 0, announcement: null };
/** The account a dialog is about. */
let target = null;
/** The online player an IP-ban dialog is about. */
let ipBanTarget = null;
let toastTimer = 0;

/* ---------------------------------------------------------------- helpers */

function el(tag, props, ...children) {
  const node = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value == null || value === false) continue;
      if (key === 'text') node.textContent = String(value);
      else if (key === 'class') node.className = value;
      else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
      else node.setAttribute(key, String(value));
    }
  }
  for (const child of children) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function formatTime(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const date = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatRemaining(until) {
  if (until == null) return '永久';
  const left = until - Date.now();
  if (left <= 0) return '即将到期';
  const days = Math.ceil(left / 86_400_000);
  return days > 1 ? `剩 ${days} 天` : `剩 ${Math.max(1, Math.ceil(left / 3_600_000))} 小时`;
}

/** datetime-local wants the operator's local wall clock, not UTC. */
function toLocalInput(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const date = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Convert datetime-local to an ISO instant with a timezone; null when empty/invalid. */
function fromLocalInput(value) {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function toast(message, isError = false) {
  const node = $('toast');
  node.textContent = message;
  node.classList.toggle('toast--error', isError);
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.hidden = true; }, 4000);
}

function explain(error) {
  return error?.data?.message || ERROR_TEXT[error?.code] || `操作失败（${error?.code || error?.message || '未知错误'}）。`;
}

class ApiError extends Error {
  constructor(status, code, data = null) {
    super(code);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

async function request(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (method !== 'GET' && method !== 'HEAD') headers['X-SP-Admin'] = '1';
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(path, {
      method, headers, credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK');
  }
  let data = null;
  if ((response.headers.get('content-type') || '').includes('application/json')) {
    try { data = await response.json(); } catch { data = null; }
  }
  if (response.status === 401 && path !== `${API}/login` && path !== `${API}/session`) {
    showLogin('登录已过期，请重新输入令牌。');
  }
  if (!response.ok) throw new ApiError(response.status, data?.error || `HTTP_${response.status}`, data);
  return data;
}

/* ----------------------------------------------------------------- views */

function showLogin(message = '') {
  $('admin-view').hidden = true;
  $('login-view').hidden = false;
  const error = $('login-error');
  error.textContent = message;
  error.hidden = !message;
  $('token').focus();
}

function showAdmin() {
  $('login-view').hidden = true;
  $('admin-view').hidden = false;
  $('session-expiry').textContent = state.expiresAt
    ? `本次登录有效至 ${formatTime(state.expiresAt)}` : '';
}

async function boot() {
  try {
    const session = await request(`${API}/session`);
    state.expiresAt = Number(session?.expiresAt) || 0;
    showAdmin();
    await Promise.all([loadAccounts(), loadAudit()]);
  } catch (error) {
    if (error.status === 401) showLogin();
    else showLogin(explain(error));
  }
}

/* ---------------------------------------------------------------- account list */

function avatarNode(account) {
  const image = el('img', {
    class: 'avatar', src: `/api/avatar/${encodeURIComponent(account.id)}`, alt: '', loading: 'lazy',
  });
  image.addEventListener('error', () => {
    const fallback = el('span', { class: 'avatar avatar--empty', text: [...String(account.name || '?')][0] || '?' });
    image.replaceWith(fallback);
  });
  return image;
}

function statusNode(account) {
  if (!account.banned) return el('span', { class: 'status status--ok', text: '正常' });
  const until = account.banned.until;
  const label = until == null ? '永久封禁' : `封禁至 ${formatTime(until)}`;
  return el('span', {
    class: 'status status--banned',
    title: [account.banned.reason || '', formatRemaining(until), account.banned.by ? `操作者 ${account.banned.by}` : '']
      .filter(Boolean).join(' · '),
  }, label, el('small', { class: 'status__sub', text: formatRemaining(until) }));
}

function actionButton(text, onClick, extraClass = '') {
  return el('button', { type: 'button', class: `ghost small ${extraClass}`.trim(), onclick: onClick, text });
}

function rowNode(account) {
  const player = el('div', { class: 'player' },
    avatarNode(account),
    el('div', { class: 'player__text' },
      el('strong', { text: `${account.name}#${account.tag}` }),
      el('small', { class: 'muted', text: `ID ${account.id}` })));

  const actions = el('div', { class: 'row-actions' },
    account.banned
      ? actionButton('解封', () => unban(account))
      : actionButton('封禁', () => openBan(account), 'danger-text'),
    actionButton('改密码', () => openPassword(account)),
    actionButton('删除', () => openDelete(account), 'danger-text'));

  return el('tr', {},
    el('td', { class: 'col-player' }, player),
    el('td', { class: 'mono', text: account.qq }),
    el('td', {}, statusNode(account)),
    el('td', { class: 'mono' }, account.online > 0
      ? el('span', { class: 'status status--online', text: `● ${account.online}` })
      : el('span', { class: 'muted', text: '—' })),
    el('td', { class: 'muted small', text: formatTime(account.createdAt) }),
    el('td', { class: 'muted small', text: formatTime(account.lastLoginAt) }),
    el('td', { class: 'col-actions' }, actions));
}

function renderAccounts() {
  const tbody = $('account-rows');
  tbody.replaceChildren(...state.accounts.map(rowNode));
  $('empty').hidden = state.accounts.length > 0;
  const shown = state.accounts.length;
  const from = state.total === 0 ? 0 : state.offset + 1;
  const to = state.offset + shown;
  $('page-info').textContent = `第 ${from}–${to} 条 · 共 ${state.total} 条`;
  $('account-total').textContent = `${state.total} 个账号`;
  $('prev').disabled = state.offset <= 0;
  $('next').disabled = state.offset + shown >= state.total;
}

async function loadAccounts() {
  const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(state.offset) });
  if (state.query) params.set('query', state.query);
  const page = await request(`${API}/accounts?${params}`);
  state.total = Number(page?.total) || 0;
  state.accounts = Array.isArray(page?.accounts) ? page.accounts : [];
  // Deleting the last row of the last page leaves the offset past the end.
  if (state.total > 0 && state.offset >= state.total) {
    state.offset = Math.max(0, Math.floor((state.total - 1) / PAGE_SIZE) * PAGE_SIZE);
    return loadAccounts();
  }
  renderAccounts();
}

/* ---------------------------------------------------------------- players */

function playerAvatar(player) {
  if (player.account?.id) return avatarNode({ id: player.account.id, name: player.name });
  return el('span', { class: 'avatar avatar--empty', text: [...String(player.name || '?')][0] || '?' });
}

function playerRow(player) {
  const label = player.name || '(未命名)';
  const identity = el('div', { class: 'player__text' },
    el('strong', { text: label }),
    el('small', { class: 'muted', text: player.account ? `账号 #${player.account.tag}` : '游客' }));
  const actions = el('div', { class: 'row-actions' },
    player.ip ? actionButton('封禁 IP', () => openIpBan(player), 'danger-text') : null,
    actionButton('踢出', () => kickPlayer(player), 'danger-text'));
  return el('tr', {},
    el('td', { class: 'col-player' }, el('div', { class: 'player' }, playerAvatar(player), identity)),
    el('td', {}, el('span', { class: player.guest ? 'status status--guest' : 'status status--ok',
      text: player.guest ? '游客' : '已登录' })),
    el('td', { class: 'mono', text: player.playerId }),
    el('td', { class: 'mono', text: player.ip || '—' }),
    el('td', { class: 'mono', text: player.roomCode || '—' }),
    el('td', { class: 'muted small', text: formatTime(player.lastSeen) }),
    el('td', { class: 'col-actions' }, actions));
}

async function loadPlayers() {
  const data = await request(`${API}/players`);
  state.players = Array.isArray(data?.players) ? data.players : [];
  $('player-total').textContent = `${Number(data?.total) || state.players.length} 人在线`;
  $('player-rows').replaceChildren(...state.players.map(playerRow));
  $('players-empty').hidden = state.players.length > 0;
}

async function kickPlayer(player) {
  const label = player.name || player.playerId;
  if (!window.confirm(`将 ${label} 踢出当前会话？\n\n这不是封禁；游客可以重新进入。`)) return;
  try {
    await request(`${API}/players/${encodeURIComponent(player.playerId)}/kick`, {
      method: 'POST', body: { reason: '管理员踢出' },
    });
    toast(`已踢出 ${label}`);
    await Promise.all([loadPlayers(), loadAudit()]);
  } catch (error) {
    toast(explain(error), true);
  }
}

/* ---------------------------------------------------------------- IP bans */

function ipBanNode(entry) {
  const expiry = entry.expiresAt == null ? '永久' : `到期 ${formatTime(entry.expiresAt)}`;
  return el('li', { class: 'ipban__item' },
    el('code', { class: 'mono', text: entry.key }),
    el('span', { class: 'muted small', text: expiry }),
    entry.reason ? el('span', { class: 'muted small', text: entry.reason }) : null,
    actionButton('解除', () => unbanIp(entry.key), 'ghost small danger-text'));
}

async function loadIpBans() {
  const data = await request(`${API}/ip-bans?limit=200`);
  state.ipBans = Array.isArray(data?.entries) ? data.entries : [];
  $('ipban-list').replaceChildren(...state.ipBans.map(ipBanNode));
  $('ipban-empty').hidden = state.ipBans.length > 0;
  $('ipban-total').textContent = `${Number(data?.total) || state.ipBans.length} 条`;
}

function openIpBan(player) {
  if (!player.ip) { toast('这个会话没有可用的 IP 地址', true); return; }
  ipBanTarget = player;
  $('ipban-target').textContent = `${player.name || '(未命名)'} · ${player.ip}`;
  $('ipban-duration').value = '86400000';
  $('ipban-reason').value = '';
  $('ipban-dialog').showModal();
}

async function unbanIp(key) {
  if (!window.confirm(`解除对 ${key} 的 IP 封禁？`)) return;
  try {
    await request(`${API}/ip-bans/unban`, { method: 'POST', body: { key } });
    toast(`已解除 ${key}`);
    await Promise.all([loadIpBans(), loadPlayers(), loadAudit()]);
  } catch (error) {
    toast(explain(error), true);
  }
}

/* ---------------------------------------------------------------- audit */

function auditNode(entry) {
  const account = entry?.name ? `${entry.name}${entry.tag ? `#${entry.tag}` : ''}` : entry?.accountId || '';
  const who = [entry?.actor || '', entry?.ip || ''].filter(Boolean).join(' · ');
  return el('li', { class: 'audit__item' },
    el('span', { class: 'audit__time mono', text: formatTime(Date.parse(entry?.at)) }),
    el('span', { class: 'audit__action', text: ACTION_TEXT[entry?.action] || entry?.action || '未知操作' }),
    account ? el('span', { class: 'audit__account', text: account }) : null,
    who ? el('span', { class: 'audit__who muted small', text: who }) : null,
    entry?.title ? el('span', { class: 'audit__reason muted small', text: `“${entry.title}”` }) : null,
    entry?.reason ? el('span', { class: 'audit__reason muted small', text: `“${entry.reason}”` }) : null);
}

async function loadAudit() {
  const data = await request(`${API}/accounts/audit?limit=${AUDIT_LIMIT}`);
  const entries = Array.isArray(data?.entries) ? data.entries.slice().reverse() : [];
  $('audit-list').replaceChildren(...entries.map(auditNode));
  $('audit-empty').hidden = entries.length > 0;
}

/* ---------------------------------------------------------------- announcement */

function announcementError(message) {
  const node = $('ann-error');
  node.textContent = message || '';
  node.hidden = !message;
}

function setAnnouncementDisabled(disabled) {
  for (const id of ['ann-enabled', 'ann-title', 'ann-text', 'ann-mode', 'ann-expires', 'ann-replace', 'ann-save', 'ann-disable']) {
    $(id).disabled = disabled;
  }
}

function fillAnnouncement(data) {
  const document = data?.document && typeof data.document === 'object' ? data.document : null;
  const legacy = data?.shape === 'legacy' && document?.enabled !== false ? document : null;
  $('ann-enabled').checked = legacy ? true : document?.enabled !== false;
  $('ann-title').value = legacy?.title || '';
  $('ann-text').value = legacy?.text || '';
  $('ann-mode').value = legacy?.displayMode === 'visit' ? 'visit' : 'once';
  $('ann-expires').value = legacy?.expiresAt ? toLocalInput(Date.parse(legacy.expiresAt)) : toLocalInput(Date.now() + 86_400_000);
  $('ann-replace-wrap').hidden = data?.shape !== 'schedule';
  $('ann-replace').checked = false;
  announcementError('');
}

function renderAnnouncement(data) {
  state.announcement = data;
  const source = data?.source?.mode || 'unknown';
  $('ann-source').textContent = `来源：${source}`;
  const file = data?.filePath ? `文件：${data.filePath}` : '';
  let status = '';
  if (source === 'panel') status = `当前公告由面板 feed 发布${data?.source?.siteId ? `（${data.source.siteId}）` : ''}，这里只读。`;
  else if (source === 'agent') status = `探针文件：${file.replace(/^文件：/, '')}`;
  else if (source === 'file') status = file;
  if (data?.shape === 'missing') status += '（文件不存在，保存后会创建）';
  if (data?.shape === 'invalid') status += `（${data?.error || '文件格式错误'}）`;
  if (data?.shape === 'schedule') status += '（当前是 announcements 日程格式）';
  $('ann-status').textContent = status;

  const warning = $('ann-warning');
  const warnings = [];
  if (source === 'agent') warnings.push('当前是 agent 源；如果探针正在管理这个文件，保存后可能被探针覆盖。');
  if (source === 'panel') warnings.push('panel 源只能查看，发布请到运维面板。');
  if (data?.shape === 'schedule') warnings.push('保存单条公告前，请勾选下方“覆盖当前日程”。');
  warning.textContent = warnings.join(' ');
  warning.hidden = warnings.length === 0;

  setAnnouncementDisabled(data?.editable !== true);
  fillAnnouncement(data);
  renderAnnEntries(data);
  $('ann-new').disabled = data?.editable !== true;

  const current = data?.current;
  $('ann-current').textContent = current
    ? `${current.title || '维护公告'} · 到期 ${formatTime(current.expiresAt)}\n${current.text || ''}`.trim()
    : '当前没有生效公告。';
  $('ann-delivery').textContent = data?.delivery?.observedAt
    ? `服务端读到：${formatTime(data.delivery.observedAt)}${data.delivery.revision ? ` · 版本 ${data.delivery.revision}` : ''}` : '';
}

async function loadAnnouncement() {
  const data = await request(`${API}/announcement`);
  renderAnnouncement(data);
}

function announcementBody(enabled) {
  const value = {
    enabled,
    title: $('ann-title').value.trim(),
    text: $('ann-text').value.trim(),
    displayMode: $('ann-mode').value,
    expiresAt: fromLocalInput($('ann-expires').value),
  };
  if (!$('ann-replace-wrap').hidden && $('ann-replace').checked) value.replaceSchedule = true;
  return value;
}

async function saveAnnouncement(enabled) {
  const data = state.announcement;
  if (!data?.editable) { toast('当前公告来源只读', true); return; }
  if (data.shape === 'schedule' && !$('ann-replace').checked) {
    toast('当前是 announcements 日程格式，请先勾选“覆盖当前日程”', true);
    return;
  }
  const body = announcementBody(enabled);
  if (enabled && (!body.title || !body.text || !body.expiresAt)) {
    announcementError('启用公告需要标题、正文和到期时间。');
    return;
  }
  announcementError('');
  try {
    await request(`${API}/announcement`, { method: 'PUT', body });
    toast(enabled ? '公告已保存' : '公告已撤下');
    await Promise.all([loadAnnouncement(), loadAudit()]);
  } catch (error) {
    announcementError(explain(error));
  }
}

/* ---------------------------------------------------------------- tabs */

function showTab(name) {
  state.tab = name;
  $('accounts-panel').hidden = name !== 'accounts';
  $('players-panel').hidden = name !== 'players';
  $('announcement-panel').hidden = name !== 'announcement';
  $('account-total').hidden = name !== 'accounts';
  for (const [id, tab] of [['tab-accounts', 'accounts'], ['tab-players', 'players'], ['tab-announcement', 'announcement']]) {
    $(id).classList.toggle('tab--active', name === tab);
    $(id).setAttribute('aria-selected', name === tab ? 'true' : 'false');
  }
  if (name === 'players') {
    Promise.all([loadPlayers(), loadIpBans()])
      .catch((error) => { if (error.status !== 401) toast(explain(error), true); });
  }
  if (name === 'announcement') {
    loadAnnouncement().catch((error) => { if (error.status !== 401) toast(explain(error), true); });
  }
}

/* ---------------------------------------------------------------- actions */

async function refreshAfterChange(message, isError = false) {
  if (message) toast(message, isError);
  try { await Promise.all([loadAccounts(), loadAudit()]); }
  catch (error) { if (error.status !== 401) toast(explain(error), true); }
}

async function unban(account) {
  try {
    await request(`${API}/accounts/${encodeURIComponent(account.id)}/unban`, { method: 'POST', body: {} });
    await refreshAfterChange(`已解封 ${account.name}#${account.tag}`);
  } catch (error) { toast(explain(error), true); }
}

function openBan(account) {
  target = account;
  $('ban-name').textContent = `${account.name}#${account.tag}`;
  $('ban-reason').value = '';
  $('ban-days').value = '7';
  $('ban-dialog').showModal();
  $('ban-reason').focus();
}

function openPassword(account) {
  target = account;
  $('password-name').textContent = `${account.name}#${account.tag}`;
  $('password-custom').value = '';
  $('password-result').hidden = true;
  $('password-value').textContent = '';
  $('password-confirm').disabled = false;
  $('password-confirm').textContent = '重置';
  $('password-dialog').showModal();
  $('password-custom').focus();
}

function openDelete(account) {
  target = account;
  $('delete-target').textContent = `${account.name}#${account.tag}`;
  $('delete-confirm').value = '';
  $('delete-submit').disabled = true;
  $('delete-dialog').showModal();
  $('delete-confirm').focus();
}

/* ---------------------------------------------------------------- wiring */

$('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const token = $('token').value.trim();
  if (!token) return;
  const button = $('login-button');
  button.disabled = true;
  $('login-error').hidden = true;
  try {
    const data = await request(`${API}/login`, { method: 'POST', body: { token } });
    $('token').value = '';
    state.expiresAt = Number(data?.expiresAt) || 0;
    showAdmin();
    showTab('accounts');
    await Promise.all([loadAccounts(), loadAudit()]);
  } catch (error) {
    $('login-error').textContent = error.status === 429 && error.code === 'RATE_LIMITED'
      ? `${explain(error)}（${ERROR_TEXT.RATE_LIMITED}）` : explain(error);
    $('login-error').hidden = false;
  } finally {
    button.disabled = false;
  }
});

$('logout').addEventListener('click', async () => {
  try { await request(`${API}/logout`, { method: 'POST', body: {} }); } catch { /* the cookie is cleared anyway */ }
  state.accounts = [];
  state.total = 0;
  state.offset = 0;
  state.query = '';
  $('query').value = '';
  state.announcement = null;
  state.players = [];
  state.ipBans = [];
  showTab('accounts');
  showLogin();
});

$('refresh').addEventListener('click', () => {
  if (state.tab === 'players') {
    Promise.all([loadPlayers(), loadIpBans()])
      .catch((error) => { if (error.status !== 401) toast(explain(error), true); });
  } else if (state.tab === 'announcement') {
    loadAnnouncement().catch((error) => { if (error.status !== 401) toast(explain(error), true); });
  } else {
    refreshAfterChange('');
  }
});

$('tab-accounts').addEventListener('click', () => showTab('accounts'));
$('tab-players').addEventListener('click', () => showTab('players'));
$('tab-announcement').addEventListener('click', () => showTab('announcement'));
$('ann-form').addEventListener('submit', (event) => {
  event.preventDefault();
  // a schedule document edits ONE entry (发布 / 修改); a legacy document keeps the single-notice save
  if (state.annEditing || state.announcement?.shape === 'schedule') saveAnnouncementEntry();
  else saveAnnouncement($('ann-enabled').checked);
});
$('ann-disable').addEventListener('click', () => {
  if (state.annEditing) { $('ann-enabled').checked = false; saveAnnouncementEntry(); return; }
  saveAnnouncement(false);
});
$('ann-new').addEventListener('click', () => fillAnnouncementEntry(null));

$('search-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  state.query = $('query').value.trim();
  state.offset = 0;
  try { await loadAccounts(); }
  catch (error) { if (error.status !== 401) toast(explain(error), true); }
});

$('prev').addEventListener('click', async () => {
  state.offset = Math.max(0, state.offset - PAGE_SIZE);
  try { await loadAccounts(); } catch (error) { if (error.status !== 401) toast(explain(error), true); }
});

$('next').addEventListener('click', async () => {
  state.offset += PAGE_SIZE;
  try { await loadAccounts(); } catch (error) { if (error.status !== 401) toast(explain(error), true); }
});

$('audit-refresh').addEventListener('click', async () => {
  try { await loadAudit(); } catch (error) { if (error.status !== 401) toast(explain(error), true); }
});

$('ban-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const account = target;
  if (!account) return;
  const days = Number($('ban-days').value);
  const reason = $('ban-reason').value.trim();
  const confirm = $('ban-confirm');
  confirm.disabled = true;
  try {
    const body = days > 0 ? { days, reason } : { reason };
    await request(`${API}/accounts/${encodeURIComponent(account.id)}/ban`, { method: 'POST', body });
    $('ban-dialog').close();
    await refreshAfterChange(`已封禁 ${account.name}#${account.tag}${days > 0 ? `（${days} 天）` : '（永久）'}`);
  } catch (error) {
    toast(explain(error), true);
  } finally {
    confirm.disabled = false;
  }
});

$('ban-cancel').addEventListener('click', () => $('ban-dialog').close());

$('password-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const account = target;
  if (!account) return;
  const custom = $('password-custom').value.trim();
  const confirm = $('password-confirm');
  confirm.disabled = true;
  try {
    const response = await request(`${API}/accounts/${encodeURIComponent(account.id)}/password`, {
      method: 'POST', body: custom ? { password: custom } : {},
    });
    $('password-value').textContent = response?.password || '';
    $('password-result').hidden = false;
    $('password-custom').value = '';
    confirm.textContent = '已重置';
    await refreshAfterChange(`已重置 ${account.name}#${account.tag} 的密码`);
  } catch (error) {
    toast(explain(error), true);
    confirm.disabled = false;
  }
});

$('password-close').addEventListener('click', () => $('password-dialog').close());

$('password-copy').addEventListener('click', async () => {
  const value = $('password-value').textContent || '';
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    toast('密码已复制');
  } catch {
    // A page on plain http has no clipboard API: select the text so a manual copy is one keystroke.
    const range = document.createRange();
    range.selectNodeContents($('password-value'));
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    toast('请按 Ctrl+C 复制');
  }
});

$('delete-confirm').addEventListener('input', () => {
  const wanted = $('delete-target').textContent || '';
  $('delete-submit').disabled = $('delete-confirm').value.trim() !== wanted;
});

$('delete-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const account = target;
  if (!account) return;
  const submit = $('delete-submit');
  submit.disabled = true;
  try {
    await request(`${API}/accounts/${encodeURIComponent(account.id)}`, { method: 'DELETE' });
    $('delete-dialog').close();
    await refreshAfterChange(`已删除 ${account.name}#${account.tag}`);
  } catch (error) {
    toast(explain(error), true);
    submit.disabled = false;
  }
});

$('delete-cancel').addEventListener('click', () => $('delete-dialog').close());

$('ipban-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const player = ipBanTarget;
  if (!player) return;
  const durationMs = Number($('ipban-duration').value) || null;
  const reason = $('ipban-reason').value.trim();
  const submit = $('ipban-submit');
  submit.disabled = true;
  try {
    await request(`${API}/players/${encodeURIComponent(player.playerId)}/ban-ip`, {
      method: 'POST', body: { durationMs, reason },
    });
    $('ipban-dialog').close();
    toast(`已封禁 IP ${player.ip}`);
    await Promise.all([loadPlayers(), loadIpBans(), loadAudit()]);
  } catch (error) {
    toast(explain(error), true);
  } finally {
    submit.disabled = false;
  }
});

$('ipban-cancel').addEventListener('click', () => $('ipban-dialog').close());
$('ipban-refresh').addEventListener('click', () => {
  loadIpBans().catch((error) => { if (error.status !== 401) toast(explain(error), true); });
});

// A dialog dismissed with Escape leaves `target` stale; the next open always overwrites it, so only the closed state
// needs cleaning up.
for (const id of ['ban-dialog', 'password-dialog', 'delete-dialog']) {
  $(id).addEventListener('close', () => { target = null; });
}
$('ipban-dialog').addEventListener('close', () => { ipBanTarget = null; });

boot();

/* ---- 公告列表：发布 / 修改 / 删除历史公告 (2026-10-29) ------------------------------------------------------------ */

/** The entry the form is editing (null = a new one). Kept on `state`: the console may load before this block runs. */

const annStatusOf = (entry, now) => {
  if (entry.enabled === false) return '已停用';
  const start = Date.parse(entry.startAt);
  const end = entry.endAt ? Date.parse(entry.endAt) : null;
  if (Number.isFinite(end) && now >= end) return '已结束';
  if (Number.isFinite(start) && start > now) return '未开始';
  return '生效中';
};

function fillAnnouncementEntry(entry) {
  state.annEditing = entry ? entry.id : null;
  $('ann-enabled').checked = entry ? entry.enabled !== false : true;
  $('ann-title').value = entry?.title || '';
  $('ann-text').value = entry?.text || '';
  $('ann-expires').value = toLocalInput(entry?.endAt ? Date.parse(entry.endAt) : Date.now() + 7 * 86_400_000);
  $('ann-replace').checked = false;
  const hint = $('ann-entry-hint');
  hint.hidden = !entry;
  hint.textContent = entry ? `正在编辑：${entry.title || entry.id}（保存会替换这一条）` : '正在新建一条公告。';
  announcementError('');
}

function renderAnnEntries(data) {
  const body = $('ann-entries');
  const rows = Array.isArray(data?.entries) ? data.entries : [];
  const now = data?.serverNow || Date.now();
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="4" class="muted small">还没有公告。填上面的表单，点“保存公告”就能发布第一条。</td></tr>';
    return;
  }
  body.innerHTML = '';
  for (const entry of rows) {
    const tr = document.createElement('tr');
    const when = Number.isFinite(Date.parse(entry.startAt)) ? formatTime(Date.parse(entry.startAt)) : '—';
    tr.innerHTML = '<td class="muted small"></td><td></td><td class="small"></td><td class="ann-table__ops"></td>';
    tr.children[0].textContent = when;
    tr.children[1].textContent = entry.title || entry.id;
    tr.children[2].textContent = annStatusOf(entry, now);
    const edit = document.createElement('button');
    edit.type = 'button'; edit.className = 'ghost small'; edit.textContent = '编辑';
    edit.addEventListener('click', () => { fillAnnouncementEntry(entry); $('ann-text').focus(); });
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'ghost small danger-text'; del.textContent = '删除';
    del.addEventListener('click', async () => {
      if (!globalThis.confirm?.(`删除公告「${entry.title || entry.id}」？此操作不可恢复。`)) return;
      try {
        await request(`${API}/announcement?entry=${encodeURIComponent(entry.id)}`, { method: 'DELETE' });
        toast('公告已删除');
        state.annEditing = null;
        await Promise.all([loadAnnouncement(), loadAudit()]);
      } catch (error) { toast(explain(error), true); }
    });
    tr.children[3].append(edit, del);
    body.append(tr);
  }
}

/** Save the form as one schedule entry (发布 or 修改), or fall back to the legacy single-notice save. */
async function saveAnnouncementEntry() {
  const data = state.announcement;
  if (!data?.editable) { toast('当前公告来源只读', true); return; }
  const title = $('ann-title').value.trim();
  const text = $('ann-text').value.trim();
  const endAt = fromLocalInput($('ann-expires').value);
  if (!text) { announcementError('公告正文不能为空。'); return; }
  const previous = state.annEditing ? (data.entries || []).find((row) => row.id === state.annEditing) : null;
  const startAt = previous?.startAt || new Date().toISOString();
  const startMs = Date.parse(startAt);
  const endMs = endAt ? Date.parse(endAt) : null;
  const body = {
    id: state.annEditing || undefined,
    type: 'popup',
    title: title || undefined,
    text,
    level: 'info',
    startAt,
    ...(endMs && endMs > startMs ? { endAt } : {}),
    format: 'plain',
    enabled: $('ann-enabled').checked !== false,
  };
  if (endMs && endMs <= startMs) { announcementError('到期时间必须晚于开始时间。'); return; }
  announcementError('');
  try {
    await request(`${API}/announcement${state.annEditing ? `?entry=${encodeURIComponent(state.annEditing)}` : ''}`, { method: 'PUT', body });
    toast(state.annEditing ? '公告已更新' : '公告已发布');
    state.annEditing = null;
    await Promise.all([loadAnnouncement(), loadAudit()]);
  } catch (error) { announcementError(explain(error)); }
}

