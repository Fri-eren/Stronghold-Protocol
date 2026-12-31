// server/accountData.js — opt-in match history, lifetime experience and settlement likes, keyed by account id.
//
// Likes are global (record id → target player id → giver account ids): several accounts upload the SAME match record
// (each player's own copy), so keying them on the record's owner would credit the wrong person. `record.selfId` names
// the account's own player in its copy, which is how 「获赞数」 knows which likes are this account's.
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { createAccountDataDisk } from './accountDataDisk.js';

/** The account copy keeps the newest 20 matches; the browser keeps its own longer history (ui/stats.js). */
const MAX_RECORDS = 20;
/**
 * Record ids the lifetime experience has already paid for. It outlives the 20-record cap by design (a device that
 * re-uploads an old page of matches, or a 清空战绩 followed by a full re-sync, must not pay twice); ~400 ids is years of
 * matches in a few KB.
 */
const PROGRESS_COUNTED_MAX = 400;
/** A burst of uploads shares one disk batch. */
const WRITE_DELAY_MS = 250;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const dictionary = (value = {}) => Object.assign(Object.create(null), value);
const changes = () => ({ accounts: dictionary(), likes: dictionary(), likesTotals: dictionary() });
const DEVICE_SETTINGS = ['prefs', 'prefsPatch', 'loadout', 'ops', 'ownership', 'notOwned', 'diy', 'skins', 'skinChoices'];

function withoutDeviceSettings(value) {
  if (!isObj(value) || !DEVICE_SETTINGS.some((key) => Object.hasOwn(value, key))) return value;
  const copy = { ...value };
  for (const key of DEVICE_SETTINGS) delete copy[key];
  return copy;
}

function historyRecord(value) {
  const record = withoutDeviceSettings(value);
  if (!Array.isArray(record.players)) return record;
  const players = record.players.map(withoutDeviceSettings);
  return players.some((row, i) => row !== record.players[i]) ? { ...record, players } : record;
}

/** The row that "is me" in a match record — the client's selfRowOf (ui/stats.js): selfId, else the first human. */
function selfRow(record) {
  const rows = Array.isArray(record?.players) ? record.players : [];
  return rows.find((p) => p && p.playerId && p.playerId === record?.selfId) || rows.find((p) => p && !p.isBot) || rows[0] || null;
}

/** The experience one record pays this account (the settlement's per-player `reward`). */
function expOf(record) {
  const v = Number(selfRow(record)?.reward);
  return Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
}

function cleanEntry(raw) {
  const records = Array.isArray(raw?.records)
    ? raw.records.filter((r) => isObj(r) && typeof r.id === 'string' && r.id)
      .sort((a, b) => (Number(b.t) || 0) - (Number(a.t) || 0))
      .slice(0, MAX_RECORDS)
      .map(historyRecord)
    : [];
  // The player ids this account calls its own. They are IDENTITY, not history: 获赞数 keeps counting them after the
  // record that first carried one is evicted (or the history is cleared).
  const selfIds = Array.isArray(raw?.selfIds) ? raw.selfIds.filter((s) => typeof s === 'string' && s) : [];
  // 等级 is the account's OWN lifetime experience (server/match/results.js reward), NOT a sum over the retained
  // records: the 20-record cap, 清空战绩 and a device switch never lower it. `counted` are the record ids already paid,
  // so a re-upload (a retry, a re-sync, a second device) pays nothing twice.
  const exp = Math.max(0, Math.floor(Number(raw?.progress?.exp) || 0));
  const counted = Array.isArray(raw?.progress?.counted)
    ? [...new Set(raw.progress.counted.filter((s) => typeof s === 'string' && s))].slice(-PROGRESS_COUNTED_MAX)
    : [];
  return { records, selfIds, progress: { exp, counted }, updatedAt: Number(raw?.updatedAt) || 0 };
}

export function createAccountDataStore({ file = null, log = console, now = Date.now, writeDelayMs = WRITE_DELAY_MS, onWrite = null, compactAfter = undefined } = {}) {
  /**
   * `likes` is the per-record detail (who liked whom on that match: the settlement's counters);
   * `likesTotals` is the lifetime count per player id, which 获赞数 reads and a record's eviction never touches.
   * @type {{ v: number, accounts: Record<string, ReturnType<typeof cleanEntry>>, likes: Record<string, Record<string, string[]>>, likesTotals: Record<string, number> }}
   */
  let doc = { v: 2, ...changes() };
  const disk = file ? createAccountDataDisk(file, log, compactAfter) : null;
  /** record id → accounts that still retain the match */
  const owners = new Map();
  /** account id → the player ids that account calls its own (record.selfId) */
  const selfIds = new Map();
  let pending = changes();
  let dirty = false;
  let scheduled = null;
  let writing = null;
  const epoch = randomUUID();
  let revision = 0;
  const versions = new WeakMap();
  const versionOf = (value) => {
    if (!value) return `${epoch}.0`;
    if (!versions.has(value)) versions.set(value, `${epoch}.${++revision}`);
    return versions.get(value);
  };

  /** Index one account's records (inverted: record id → account, and the player ids that account calls its own). */
  const index = (id, records) => {
    const mine = selfIds.get(id) || new Set(doc.accounts[id]?.selfIds || []);
    for (const record of records) {
      if (!owners.has(record.id)) owners.set(record.id, new Set());
      owners.get(record.id).add(id);
      if (typeof record.selfId === 'string' && record.selfId) mine.add(record.selfId);
    }
    selfIds.set(id, mine);
  };
  const unindex = (id, records) => {
    for (const record of records) {
      const set = owners.get(record.id);
      if (set?.delete(id) && !set.size) owners.delete(record.id);
    }
  };
  const reindex = () => {
    owners.clear();
    selfIds.clear();
    for (const [id, entry] of Object.entries(doc.accounts)) index(id, entry.records);
  };

  const stage = (table, key, value) => {
    if (!disk) return;
    pending[table][key] = table === 'accounts' ? { ...pending[table][key], ...value } : value;
    dirty = true;
  };

  /** Coalesce changes, and acknowledge each mutation only after its batch is committed. */
  const persist = () => {
    if (!disk || !dirty) return writing || Promise.resolve();
    if (scheduled) return scheduled;
    scheduled = new Promise((resolve) => setTimeout(resolve, writeDelayMs)).then(async () => {
      await writing?.catch(() => {});
      scheduled = null;
      const batch = pending;
      pending = changes();
      dirty = false;
      writing = disk.write(batch, () => ({ ...doc, ...Object.fromEntries(
        Object.keys(batch).map((table) => [table, { ...doc[table] }]),
      ) })).catch((err) => {
        for (const table of Object.keys(batch)) {
          for (const [key, value] of Object.entries(batch[table])) {
            if (table === 'accounts') pending.accounts[key] = { ...value, ...pending.accounts[key] };
            else if (!Object.hasOwn(pending[table], key)) pending[table][key] = value;
          }
        }
        dirty = true;
        throw err;
      }).finally(() => { writing = null; });
      await writing;
      onWrite?.();
    });
    return scheduled;
  };

  const changeEntry = (id, entry, patch) => {
    if (!Object.keys(patch).length) return entry;
    patch.updatedAt = now();
    const next = { ...entry, ...patch };
    stage('accounts', id, Object.hasOwn(doc.accounts, id) ? patch : next);
    doc.accounts[id] = next;
    return next;
  };

  const recordLikes = (recordId) => (isObj(doc.likes[recordId]) ? doc.likes[recordId] : {});

  const summary = (entry, accountId = null, recordId = null, giverId = null) => {
    const mine = selfIds.get(accountId) || new Set(entry.selfIds || []);
    // 获赞数 is the lifetime total of the account's own player rows: it is NOT recomputed from the retained records,
    // so the 20-record cap and 清空战绩 never lower it.
    let got = 0;
    for (const playerId of mine) got += Number(doc.likesTotals[playerId]) || 0;
    const counts = dictionary();
    const liked = [];
    if (recordId) {
      for (const [playerId, givers] of Object.entries(recordLikes(recordId))) {
        if (!Array.isArray(givers) || !givers.length) continue;
        counts[playerId] = givers.length;
        if (giverId && givers.includes(giverId)) liked.push(playerId);
      }
    }
    return { records: entry.records, progress: { exp: entry.progress.exp }, likes: { got, counts: { ...counts }, mine: liked } };
  };

  return {
    /** Drain pending changes and give a failed batch another attempt on shutdown. */
    async flush() {
      if (scheduled) { try { await scheduled; } catch { /* reported where the change was made */ } }
      if (writing) { try { await writing; } catch { /* retry below */ } }
      if (dirty) await persist();
    },
    async load({ migrate = true } = {}) {
      if (!disk) return;
      try {
        const raw = await disk.load();
        if (raw === null) return;
        doc = { v: 2, accounts: dictionary(), likes: dictionary(raw?.likes), likesTotals: dictionary(raw?.likesTotals) };
        let trimmed = false;
        if (isObj(raw?.accounts)) {
          for (const [id, entry] of Object.entries(raw.accounts)) {
            const old = cleanEntry(entry);
            if (!isObj(entry?.progress)) {
              // An account from before the lifetime experience (0.3.x): keep the level its retained records already
              // show — the migration is one-time and written back below.
              old.progress = { exp: old.records.reduce((sum, r) => sum + expOf(r), 0), counted: old.records.map((r) => r.id).slice(-PROGRESS_COUNTED_MAX) };
              trimmed = true;
            }
            doc.accounts[id] = old;
            if (old.records.length !== (Array.isArray(entry?.records) ? entry.records.length : 0)) trimmed = true;
            // migrate the first layout: likes lived inside each account's entry
            if (isObj(entry?.likes?.byRecord)) {
              trimmed = true;
              for (const [record, byPlayer] of Object.entries(entry.likes.byRecord)) {
                if (!isObj(byPlayer)) continue;
                doc.likes[record] = dictionary(doc.likes[record]);
                for (const [playerId, givers] of Object.entries(byPlayer)) {
                  if (!Array.isArray(givers) || !givers.length) continue;
                  const list = doc.likes[record][playerId] || [];
                  doc.likes[record][playerId] = [...new Set([...list, ...givers])];
                }
              }
            }
          }
        }
        // Migrate: a document from before the lifetime counters derives them from the per-record likes it kept.
        let totalsMigrated = false;
        if (!isObj(raw?.likesTotals)) {
          for (const byPlayer of Object.values(doc.likes)) {
            if (!isObj(byPlayer)) continue;
            for (const [playerId, givers] of Object.entries(byPlayer)) {
              if (!Array.isArray(givers) || !givers.length) continue;
              doc.likesTotals[playerId] = (Number(doc.likesTotals[playerId]) || 0) + givers.length;
            }
          }
          totalsMigrated = true;
        }
        reindex();
        if (totalsMigrated) trimmed = true;
        // a history that predates the 20-record cap, and the likes of records nobody holds any more, are dropped
        // from the document (and written back below) instead of sitting in it forever
        for (const recordId of Object.keys(doc.likes)) {
          if (owners.has(recordId)) continue;
          delete doc.likes[recordId];
          trimmed = true;
        }
        if (migrate && trimmed) await disk.snapshot(doc);
      } catch (err) {
        log.error?.('[account-data] cannot load saved data', err);
        throw err;
      }
    },

    /** The account's synced copy; `recordId`/`giverId` fill the per-record like counters the settlement asks for. */
    get(accountId, { recordId = null, giverId = null } = {}) {
      const entry = doc.accounts[accountId];
      return entry ? summary(entry, accountId, recordId, giverId) : { records: [], likes: { got: 0, counts: {}, mine: [] } };
    },

    /** Send changed records and the current likes and experience. */
    sync(accountId, known) {
      const { records, ...small } = this.get(accountId);
      const recordsVersion = versionOf(records.length ? records : null);
      const out = { ...small, recordsVersion };
      if (known.records !== recordsVersion) {
        const keys = records.map(versionOf);
        if (known.keys) {
          out.recordKeys = keys;
          out.recordChanges = records.flatMap((record, i) => known.keys.has(keys[i]) ? [] : [[keys[i], record]]);
        } else out.records = records;
      }
      return out;
    },

    /**
     * Merge records by id (newest first by `t`).
     * `mode: 'replace'` makes `records` the account's whole list instead of an addition — what 清空战绩 needs, and
     * what a client that lost its local copy re-syncs with. Clients that upload only what changed (the normal case)
     * leave the mode unset, so the cost of an upload is the size of the change, not of the history.
     */
    async update(accountId, { records = null, mode = null } = {}) {
      const entry = doc.accounts[accountId] || cleanEntry(null);
      const patch = {};
      if (Array.isArray(records)) {
        const previous = entry.records;
        const byId = new Map(mode === 'replace' ? [] : previous.map((r) => [r.id, r]));
        for (const record of records) {
          if (!isObj(record) || typeof record.id !== 'string' || !record.id) continue;
          byId.set(record.id, historyRecord(record));
        }
        const nextRecords = [...byId.values()].sort((a, b) => (Number(b.t) || 0) - (Number(a.t) || 0)).slice(0, MAX_RECORDS);
        if (!isDeepStrictEqual(nextRecords, previous)) {
          patch.records = nextRecords;
          unindex(accountId, previous);
          index(accountId, nextRecords);
          // Drop likes only after the last account's copy is gone.
          for (const record of previous) {
            if (owners.has(record.id) || !Object.hasOwn(doc.likes, record.id)) continue;
            delete doc.likes[record.id];
            stage('likes', record.id, null);
          }
          const nextSelfIds = [...selfIds.get(accountId)];
          if (!isDeepStrictEqual(nextSelfIds, entry.selfIds)) patch.selfIds = nextSelfIds;
        }
        // 等级: pay for the records this account had not been paid for yet. A retry, a second device or a re-sync that
        // re-sends an old record pays nothing twice (ids already counted), and the 20-record cap never takes it back.
        const counted = new Set(entry.progress.counted);
        let gained = 0;
        for (const record of records) {
          if (!isObj(record) || typeof record.id !== 'string' || !record.id || counted.has(record.id)) continue;
          counted.add(record.id);
          gained += expOf(record);
        }
        if (counted.size !== entry.progress.counted.length) {
          patch.progress = { exp: entry.progress.exp + gained, counted: [...counted].slice(-PROGRESS_COUNTED_MAX) };
        }
      }
      const next = changeEntry(accountId, entry, patch);
      await persist();
      return summary(next, accountId);
    },

    /** The likes of one record: the settlement screen's counters and the giver's own choices. */
    likesOf(recordId, giverId = null) {
      if (!owners.has(recordId) && !isObj(doc.likes[recordId])) return { ok: false, code: 'RECORD_NOT_FOUND' };
      const byPlayer = recordLikes(recordId);
      const counts = dictionary();
      const mine = [];
      for (const [playerId, givers] of Object.entries(byPlayer)) {
        if (!Array.isArray(givers) || !givers.length) continue;
        counts[playerId] = givers.length;
        if (giverId && givers.includes(giverId)) mine.push(playerId);
      }
      return { ok: true, counts: { ...counts }, mine };
    },

    /** One like per giver per target on a record. */
    async like(recordId, giverId, playerId) {
      if (typeof playerId !== 'string' || !playerId) return { ok: false, code: 'BAD_TARGET' };
      if (!owners.has(recordId) && !isObj(doc.likes[recordId])) return { ok: false, code: 'RECORD_NOT_FOUND' };
      const byPlayer = recordLikes(recordId);
      const givers = Object.hasOwn(byPlayer, playerId) && Array.isArray(byPlayer[playerId]) ? byPlayer[playerId] : [];
      if (!givers.includes(giverId)) {
        doc.likes[recordId] = { ...byPlayer, [playerId]: [...givers, giverId] };
        stage('likes', recordId, doc.likes[recordId]);
        // the lifetime counter moves with the like, so evicting the record later cannot take it back
        doc.likesTotals[playerId] = (Number(doc.likesTotals[playerId]) || 0) + 1;
        stage('likesTotals', playerId, doc.likesTotals[playerId]);
      }
      await persist();
      return this.likesOf(recordId, giverId);
    },

    /** The account's lifetime experience (0 for an account that has never played). */
    progressOf(accountId) { return { exp: Math.max(0, Math.floor(Number(doc.accounts[accountId]?.progress?.exp) || 0)) }; },
    accountIds() { return Object.keys(doc.accounts); },

    /**
     * Set the lifetime experience outright — the account-admin API and tools/set-level.mjs. It is independent of the
     * records by design: this is what "set the level" changes, and later uploads keep counting on top of it.
     */
    async setProgress(accountId, exp) {
      const entry = doc.accounts[accountId] || cleanEntry(null);
      const next = Math.max(0, Math.floor(Number(exp) || 0));
      // The records this account already holds are covered by the new total: mark them paid, so a later re-sync that
      // re-sends them does not inflate the number the operator just set.
      const counted = new Set(entry.progress.counted);
      for (const record of entry.records) if (record && record.id) counted.add(record.id);
      const progress = { exp: next, counted: [...counted].slice(-PROGRESS_COUNTED_MAX) };
      if (!isDeepStrictEqual(progress, entry.progress)) changeEntry(accountId, entry, { progress });
      await persist();
      return { exp: next };
    },
  };
}
