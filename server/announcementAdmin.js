// server/announcementAdmin.js — the announcement editor behind the account console (/admin).
//
// The game already has three announcement sources (server/announcement.js):
//   file  — a hand-written JSON file (SP_ANNOUNCEMENT_FILE);
//   agent — the probe-managed file (SP_ANNOUNCEMENT_AGENT_FILE, default /var/lib/stronghold-announcement/announcement.json);
//   panel — a remote feed that only the ops panel can publish.
// This module edits the file behind `file` or `agent`. It never writes a `panel` source, and it only writes the exact
// path the server configured — never a path sent by the browser.
//
// The document may be the legacy single notice (`{enabled,title,text,expiresAt,displayMode}`) or the newer schedule
// (`{announcements:[...]}`). The console's form edits one legacy notice; replacing a schedule requires an explicit
// `replaceSchedule: true`, so opening the page and pressing save cannot silently discard a schedule.
//
// Writes are atomic (temp file in the same directory + rename) so the reader never sees half a JSON document. The
// caller records `announcement.update` / `announcement.disable` in the same audit log as the account actions.

import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { parseAnnouncement } from './announcement.js';
import { parseAnnouncements } from '../shared/announcements.js';

/** The reader itself refuses files over 16 KiB; the editor keeps the same bound. */
export const ANNOUNCEMENT_FILE_MAX = 16 * 1024;

const fail = (code, message, status = 400) => Object.assign(new Error(message), { code, status });

/** Does this source have a file this process may edit? `panel` is published by the ops panel only. */
export const editableSource = (mode) => mode === 'file' || mode === 'agent';

/**
 * @param {{ source?: { mode: string, siteId?: string | null },
 *           filePath: string,
 *           read: () => Promise<{ title: string, text: string, expiresAt: number } | null>,
 *           reload?: () => Promise<unknown>,
 *           delivery?: () => { revision?: number | null, observedAt?: number | null },
 *           now?: () => number }} deps
 */
export function createAnnouncementAdmin({ source = { mode: 'agent', siteId: null }, filePath, read, reload = null,
  delivery = null, now = Date.now }) {
  const editable = editableSource(source.mode) && typeof filePath === 'string' && filePath.length > 0;

  /** Read the configured file. A missing file is normal; an unreadable one is reported to the operator. */
  const readDocument = async () => {
    let stat;
    try { stat = await fs.stat(filePath); }
    catch (error) {
      if (error.code === 'ENOENT') return { shape: 'missing', document: null };
      throw fail('ANNOUNCEMENT_READ_FAILED', `公告文件读取失败：${error.message}`, 503);
    }
    // The operator-only admin console receives these file diagnostics verbatim.
    if (!stat.isFile()) return { shape: 'invalid', document: null, error: '不是普通文件' }; // i18n-ignore
    if (stat.size > ANNOUNCEMENT_FILE_MAX) return { shape: 'invalid', document: null, error: '文件超过 16 KiB' }; // i18n-ignore
    let text;
    try { text = await fs.readFile(filePath, 'utf8'); }
    catch (error) { throw fail('ANNOUNCEMENT_READ_FAILED', `公告文件读取失败：${error.message}`, 503); }
    let document;
    try { document = JSON.parse(text.replace(/^\uFEFF/, '')); }
    catch { return { shape: 'invalid', document: null, error: 'JSON 格式错误' }; } // i18n-ignore
    if (!document || typeof document !== 'object' || Array.isArray(document))
      return { shape: 'invalid', document: null, error: '顶层必须是 JSON 对象' }; // i18n-ignore
    return { shape: Array.isArray(document.announcements) ? 'schedule' : 'legacy', document };
  };

  /** Atomically replace the file, preserving its mode (default 0644 for a new file). */
  const writeDocument = async (document) => {
    const dir = path.dirname(filePath);
    try { await fs.mkdir(dir, { recursive: true }); }
    catch (error) { throw fail('ANNOUNCEMENT_SAVE_FAILED', `公告目录不可写：${error.message}`, 503); }
    let mode = 0o644;
    try { mode = ((await fs.stat(filePath)).mode & 0o777) || 0o644; } catch { /* a new file */ }
    const tmp = path.join(dir, `.announcement-${process.pid}-${randomBytes(6).toString('hex')}.tmp`);
    let handle;
    try {
      handle = await fs.open(tmp, 'wx', mode);
      await handle.writeFile(`${JSON.stringify(document, null, 2)}\n`);
      await handle.sync();
      await handle.close();
      handle = null;
      await fs.rename(tmp, filePath);
    } catch (error) {
      await handle?.close().catch(() => {});
      await fs.unlink(tmp).catch(() => {});
      throw fail('ANNOUNCEMENT_SAVE_FAILED', `公告文件写入失败：${error.message}`, 503);
    }
  };

  /** What the console shows on load: source, file shape, the editable document and the currently visible notice. */
  const get = async () => {
    let file = { shape: source.mode === 'panel' ? 'external' : 'missing', document: null };
    if (editable) file = await readDocument();
    const current = typeof read === 'function' ? await read() : null;
    return {
      source: { mode: source.mode, siteId: source.siteId ?? null },
      filePath,
      editable,
      probeMayOverwrite: source.mode === 'agent',
      ...file,
      current,
      delivery: typeof delivery === 'function' ? delivery() : null,
    };
  };

  /**
   * Save one legacy notice, or disable announcements. The browser sends the fields, never a path.
   * @param {{ enabled?: boolean, title?: string, text?: string, displayMode?: string, expiresAt?: string,
   *           replaceSchedule?: boolean }} value
   */
  const save = async (value) => {
    if (!editable) throw fail('ANNOUNCEMENT_SOURCE_READONLY',
      source.mode === 'panel'
        ? '当前公告来源是 panel，只能在运维面板发布'
        : '当前公告来源没有可编辑的本地文件', 409);

    const file = await readDocument();
    if (file.shape === 'schedule' && value?.replaceSchedule !== true)
      throw fail('SCHEDULE_DOCUMENT', '当前是 announcements 日程格式；要覆盖为单条公告，请勾选“覆盖日程”', 409);

    const enabled = value?.enabled !== false;
    let document;
    if (!enabled) {
      document = { enabled: false };
    } else {
      let notice;
      try {
        notice = parseAnnouncement({
          enabled: true,
          title: value?.title,
          text: value?.text,
          displayMode: value?.displayMode,
          expiresAt: value?.expiresAt,
        });
      } catch (error) {
        throw fail('INVALID_ANNOUNCEMENT', error.message);
      }
      if (!notice) throw fail('INVALID_ANNOUNCEMENT', '公告内容无效');
      if (notice.expiresAt <= now()) throw fail('EXPIRED', '到期时间必须晚于现在');
      document = {
        enabled: true,
        title: notice.title,
        text: notice.text,
        displayMode: notice.displayMode || 'once',
        expiresAt: new Date(notice.expiresAt).toISOString(),
      };
    }

    await writeDocument(document);
    const current = typeof reload === 'function' ? await reload() : typeof read === 'function' ? await read() : null;
    return {
      source: { mode: source.mode, siteId: source.siteId ?? null },
      filePath,
      editable,
      shape: 'legacy',
      document,
      current,
      delivery: typeof delivery === 'function' ? delivery() : null,
    };
  };

  /**
   * The schedule entries of the configured file, newest first — the console's history list (发布 / 修改 / 删除 work on
   * one entry at a time, 2026-10-29). A legacy single notice is shown as one entry so the list is never empty.
   */
  const entries = async () => {
    if (!editable) return [];
    const file = await readDocument();
    const rows = file.shape === 'schedule' ? (file.document.announcements || []) : [];
    const list = file.shape === 'legacy' && file.document?.enabled !== false && file.document?.text
      ? [{ id: 'legacy', text: file.document.text, title: file.document.title, startAt: Date.parse(file.document.expiresAt) || 0,
        endAt: null, level: 'info', enabled: file.document.enabled !== false, legacy: true }]
      : rows.map((row) => ({ ...row }));
    // newest first: startAt is the ISO string of the file, so compare parsed times (a legacy entry sorts last)
    const when = (row) => (Number.isFinite(Date.parse(row?.startAt)) ? Date.parse(row.startAt) : 0);
    return list.sort((a, b) => when(b) - when(a));
  };

  /**
   * Create or replace ONE schedule entry (the console's 发布 / 修改). The whole document is validated with
   * parseAnnouncements before anything is written, so a bad edit never replaces a good schedule. A legacy document is
   * only converted when `replaceSchedule` is true — the same guard as save().
   * @param {{ id?: string, type?: 'scroll'|'popup', text: string, title?: string, level?: string, startAt: string,
   *           endAt?: string, durationSeconds?: number, enabled?: boolean, format?: 'plain'|'markdown',
   *           url?: string, autoPopup?: boolean, replaceSchedule?: boolean }} value
   */
  const upsertEntry = async (value) => {
    if (!editable) throw fail('ANNOUNCEMENT_SOURCE_READONLY', '当前公告来源没有可编辑的本地文件', 409);
    const file = await readDocument();
    if (file.shape === 'legacy' && value?.replaceSchedule !== true)
      throw fail('LEGACY_DOCUMENT', '当前文件是单条公告格式；要改成公告列表，请勾选“覆盖为公告列表”', 409);
    const id = typeof value?.id === 'string' && value.id.trim() ? value.id.trim() : `a${Date.now().toString(36)}`;
    const base = file.shape === 'schedule' ? (file.document.announcements || []) : [];
    const entry = {
      id,
      type: value?.type === 'popup' ? 'popup' : 'scroll',
      text: value?.text,
      ...(value?.title ? { title: value.title } : {}),
      level: value?.level || 'info',
      startAt: value?.startAt,
      ...(value?.type === 'popup' ? (value?.endAt ? { endAt: value.endAt } : {}) : { durationSeconds: value?.durationSeconds }),
      ...(value?.format ? { format: value.format } : {}),
      ...(value?.url ? { url: value.url } : {}),
      ...(value?.autoPopup === false ? { autoPopup: false } : {}),
      enabled: value?.enabled !== false,
    };
    const next = base.filter((row) => row?.id !== id).concat(entry);
    let document;
    try {
      parseAnnouncements({ announcements: next });
      document = { announcements: next };
    } catch (error) {
      throw fail('INVALID_ANNOUNCEMENT', error.message);
    }
    await writeDocument(document);
    const current = typeof reload === 'function' ? await reload() : typeof read === 'function' ? await read() : null;
    return { source: { mode: source.mode, siteId: source.siteId ?? null }, filePath, editable, shape: 'schedule', document, entry, current, delivery: typeof delivery === 'function' ? delivery() : null };
  };

  /** Delete one schedule entry by id (the console's 删除历史公告). Ids are validated by the schedule parser. */
  const deleteEntry = async (id) => {
    if (!editable) throw fail('ANNOUNCEMENT_SOURCE_READONLY', '当前公告来源没有可编辑的本地文件', 409);
    const file = await readDocument();
    if (file.shape !== 'schedule') throw fail('LEGACY_DOCUMENT', '当前文件是单条公告格式，没有可删除的列表项', 409);
    const before = file.document.announcements || [];
    const next = before.filter((row) => row?.id !== id);
    if (next.length === before.length) throw fail('ANNOUNCEMENT_NOT_FOUND', '没有这个公告', 404);
    parseAnnouncements({ announcements: next });
    await writeDocument({ announcements: next });
    const current = typeof reload === 'function' ? await reload() : typeof read === 'function' ? await read() : null;
    return { source: { mode: source.mode, siteId: source.siteId ?? null }, filePath, editable, shape: 'schedule', document: { announcements: next }, removed: id, current, delivery: typeof delivery === 'function' ? delivery() : null };
  };

  return { get, save, entries, upsertEntry, deleteEntry, get editable() { return editable; }, get source() { return { ...source }; }, get filePath() { return filePath; } };
}
