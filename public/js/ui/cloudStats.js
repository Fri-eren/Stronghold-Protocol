// Account sync keeps browser history available offline and uploads recent records in small batches.
import { useEffect, useState } from '../../vendor/hooks.module.js';
import { loadStats, saveStats, subscribeStats } from './stats.js';
import { currentAccount, matchHistoryAvailable, onAccountChange, refreshAccount, timeoutSignal } from './accounts.js';
import { loadPref, savePref } from '../store.js';
import { N_ } from '../../../shared/i18n.js';

const listeners = new Set();
const NO_SERVICE = N_('本服未接入账号服务（成就与战绩只保存在这台设备的浏览器里）');
const RECORD_LIMIT = 20;
const UPLOAD_CHUNK = 3;
const UPLOAD_GAP_MS = 20000;
const UPLOAD_DELAY_MS = 60000;
const SYNC_MS = 60000;

const emptyRemote = () => ({ records: [], likes: null, progress: null });
const newestFirst = (a, b) => (Number(b.t) || 0) - (Number(a.t) || 0);
const notify = () => { for (const fn of listeners) { try { fn(); } catch { /* ignore */ } } };
let session = null;
let started = false;

function activeSession() {
  const id = matchHistoryAvailable() ? currentAccount()?.id : undefined;
  if (session?.id === id) return session;
  if (session) clearTimeout(session.timer);
  session = id ? { id, remote: emptyRemote(), recordsVersion: '', lastSync: 0,
    recordCache: new Map(), queue: Promise.resolve(), syncing: null, uploading: null, timer: null,
    retryDelay: 0, nextUpload: 0, recordsAfter: 0 } : null;
  return session;
}

const isCurrent = (state) => state === activeSession();

function enqueue(state, job) {
  const operation = state.queue.then(() => { if (isCurrent(state)) return job(); });
  state.queue = operation.catch(() => {});
  return operation;
}

function byId(records) {
  return new Map(records.filter((record) => record && typeof record.id === 'string' && record.id)
    .map((record) => [record.id, record]));
}

function mergeIntoLocal(records, accountId) {
  if (!records.length) return;
  const stats = loadStats();
  const local = byId(stats.records);
  const size = local.size;
  for (const record of records) {
    if (record && typeof record.id === 'string' && record.id && !local.has(record.id)) {
      local.set(record.id, { ...record, cloudAccountId: accountId });
    }
  }
  if (local.size !== size) saveStats({ ...stats, records: [...local.values()].sort(newestFirst) });
}

async function accountFetch(path, { method = 'GET', body, account, background = false } = {}) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const res = await fetch(`/api/account/${path}`, {
    method, credentials: 'same-origin',
    headers: { ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(account ? { 'X-SP-Account': account } : {}) },
    body: payload,
    signal: timeoutSignal(20000),
    keepalive: background && payload !== undefined && new TextEncoder().encode(payload).length <= 60 * 1024,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    if (data.code === 'ACCOUNT_DATA_OFF') void refreshAccount();
    const err = new Error(data.code === 'AUTH_REQUIRED' ? N_('请先登录账号') : (data.code || N_('账号服务请求失败')));
    err.code = data.code;
    if (res.status === 429) err.retryAfterMs = (Number(res.headers.get('Retry-After')) || 60) * 1000;
    throw err;
  }
  return data;
}

export function accountApi(path, { body } = {}) {
  return accountFetch(path, { method: body === undefined ? 'GET' : 'POST', body, account: currentAccount()?.id });
}

function applySummary(state, data) {
  if (data.likes) state.remote.likes = data.likes;
  const exp = Number(data.progress?.exp);
  if (Number.isFinite(exp) && exp >= 0) state.remote.progress = { exp: Math.floor(exp) };
}

function rememberSynced(state, records) {
  if (!records.length) return;
  const key = `cloudRecordIds.${state.id}`;
  const saved = loadPref(key, []);
  const ids = new Set(Array.isArray(saved) ? saved : []);
  for (const record of records) ids.add(record.id);
  if (!Array.isArray(saved) || ids.size !== saved.length) savePref(key, [...ids].slice(-400));
}

async function pull(state) {
  const params = new URLSearchParams({ sync: '1', records: state.recordsVersion,
    keys: [...state.recordCache.keys()].join(',') });
  const data = await accountFetch(`data?${params}`, { account: state.id });
  if (!isCurrent(state) || state.clearing) return;
  if (Array.isArray(data.recordKeys) && Array.isArray(data.recordChanges)) {
    const cache = new Map([...state.recordCache, ...data.recordChanges]);
    state.recordCache = new Map(data.recordKeys.map((key) => [key, cache.get(key)]));
    state.remote.records = [...state.recordCache.values()];
  } else if (Array.isArray(data.records)) state.remote.records = data.records;
  if (Array.isArray(data.recordKeys) || Array.isArray(data.records)) {
    mergeIntoLocal(state.remote.records, state.id);
    rememberSynced(state, state.remote.records);
  }
  state.recordsVersion = data.recordsVersion || '';
  applySummary(state, data);
  state.lastSync = Date.now();
  notify();
}

export function syncRecords() {
  const state = activeSession();
  if (!state || (state.lastSync && Date.now() - state.lastSync < SYNC_MS)) return Promise.resolve();
  if (state.syncing) return state.syncing;
  state.syncing = enqueue(state, () => pull(state)).finally(() => { state.syncing = null; });
  return state.syncing;
}

export function scheduleUpload(delay = UPLOAD_DELAY_MS) {
  const state = activeSession();
  if (!state || state.timer) return;
  const jitter = Math.random() * 5000;
  if (delay === UPLOAD_DELAY_MS) state.recordsAfter = Date.now() + delay + jitter;
  state.timer = setTimeout(() => {
    state.timer = null;
    void uploadRecords().catch(() => {});
  }, Math.max(delay + jitter, state.nextUpload - Date.now(), state.recordsAfter - Date.now()));
}

async function push(state, { recordId, background }) {
  if (!state.lastSync) await pull(state);
  if (!isCurrent(state) || state.clearing) return 0;
  const current = byId(state.remote.records);
  const local = loadStats().records.filter((record) => record && (!record.cloudAccountId || record.cloudAccountId === state.id));
  const saved = loadPref(`cloudRecordIds.${state.id}`, []);
  const synced = new Set(Array.isArray(saved) ? saved : []);
  const candidates = byId([...current.values(), ...local.filter((record) => !current.has(record.id)
    && !record.cloudAccountId && !synced.has(record.id))]);
  const pending = [...candidates.values()].sort(newestFirst).slice(0, RECORD_LIMIT)
    .filter((record) => !current.has(record.id));
  const target = recordId && local.find((record) => record?.id === recordId);
  const batch = recordId ? (target && !current.has(recordId) ? [target] : [])
    : Date.now() < state.recordsAfter ? [] : pending.slice(0, UPLOAD_CHUNK);
  if (!batch.length) return 0;
  const data = await accountFetch('data', {
    method: 'PUT', account: state.id, background,
    body: { records: batch.map(({ cloudAccountId, ...record }) => record), echo: false },
  });
  if (!isCurrent(state)) return 0;
  rememberSynced(state, batch);
  for (const record of batch) current.set(record.id, record);
  state.remote.records = [...current.values()].sort(newestFirst).slice(0, RECORD_LIMIT);
  applySummary(state, data);
  if (batch.length) state.nextUpload = Date.now() + UPLOAD_GAP_MS;
  if (pending.some((record) => !current.has(record.id))) scheduleUpload(UPLOAD_GAP_MS);
  notify();
  return batch.length;
}

export function uploadRecords({ recordId = null, background = false } = {}) {
  const state = activeSession();
  if (!state) return Promise.resolve(0);
  if (!recordId && state.uploading) return state.uploading;
  const operation = enqueue(state, async () => {
    if (!recordId && Date.now() < state.nextUpload) {
      scheduleUpload(state.nextUpload - Date.now());
      return 0;
    }
    try {
      const count = await push(state, { recordId, background });
      state.retryDelay = 0;
      return count;
    } catch (error) {
      if (isCurrent(state) && !['AUTH_REQUIRED', 'ACCOUNT_CHANGED', 'ACCOUNT_DATA_OFF', 'BODY_TOO_LARGE'].includes(error.code)) {
        state.retryDelay = Math.min(120000, Math.max(state.retryDelay * 2, error.retryAfterMs || 4000));
        state.nextUpload = Date.now() + state.retryDelay;
        clearTimeout(state.timer);
        state.timer = null;
        scheduleUpload(state.retryDelay);
      }
      throw error;
    }
  });
  if (recordId) return operation;
  state.uploading = operation.finally(() => { state.uploading = null; });
  return state.uploading;
}

export const importDeviceRecords = () => uploadRecords();

export function currentRecords() {
  const state = activeSession();
  const remote = state?.remote || emptyRemote();
  const known = byId(remote.records);
  const extra = loadStats().records.filter((r) => r && r.id && !known.has(r.id));
  return { records: [...remote.records, ...extra], source: state ? 'account' : 'device', local: !state,
    ready: true, failed: false, likes: remote.likes ? { got: Number(remote.likes.got) || 0 } : null,
    lastSync: state?.lastSync || 0, progress: remote.progress, extraLocal: extra.length };
}

export function accountProgress() { return activeSession()?.remote.progress || null; }

export function recordIsSynced(recordId) {
  return activeSession()?.remote.records.some((record) => record.id === recordId) === true;
}

/** A manual like can upload just the current settlement before its normal upload window. */
export async function ensureUploaded(recordId) {
  const state = activeSession();
  if (!state || !recordId) return false;
  if (recordIsSynced(recordId)) return true;
  try {
    await uploadRecords({ recordId });
    return isCurrent(state) && recordIsSynced(recordId);
  } catch { return false; }
}

export async function clearAccountRecords() {
  const state = activeSession();
  if (!state) return;
  if (state.clearing) return state.clearing;
  state.clearing = enqueue(state, async () => {
    const data = await accountFetch('data', {
      method: 'PUT', body: { records: [], mode: 'replace', echo: false }, account: state.id,
    });
    if (!isCurrent(state)) return;
    state.remote.records = [];
    state.recordCache.clear();
    state.recordsVersion = '';
    applySummary(state, data);
    notify();
  }).finally(() => { state.clearing = null; });
  return state.clearing;
}

export async function loadFriendRecords() { throw new Error(NO_SERVICE); }

export function useRecords() {
  const [cur, setCur] = useState(currentRecords);
  useEffect(() => {
    const fn = () => setCur(currentRecords());
    listeners.add(fn);
    const offStats = subscribeStats(fn);
    const onStorage = (e) => { if (!e.key || e.key.startsWith('sp.pref.stats')) fn(); };
    addEventListener('storage', onStorage);
    void syncRecords().catch(() => {});
    const id = setInterval(() => { if (!document.hidden) void syncRecords().catch(() => {}); }, SYNC_MS);
    return () => { listeners.delete(fn); offStats(); removeEventListener('storage', onStorage); clearInterval(id); };
  }, []);
  return cur;
}

export function startCloudStats() {
  if (started) return;
  started = true;
  const onAccount = () => {
    const previous = session;
    const state = activeSession();
    if (previous !== state) notify();
    if (state && !state.lastSync) {
      void syncRecords().catch(() => {});
      scheduleUpload();
    }
  };
  onAccountChange(onAccount);
  onAccount();
  setInterval(() => { if (!document.hidden) void uploadRecords().catch(() => {}); }, 90000);
  addEventListener('online', () => { void uploadRecords().catch(() => {}); });
  addEventListener('pagehide', () => { void uploadRecords({ background: true }).catch(() => {}); });
}
