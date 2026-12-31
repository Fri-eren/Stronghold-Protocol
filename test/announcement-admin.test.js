// The announcement editor behind /admin (server/announcementAdmin.js): the configured file only, legacy notices,
// schedule confirmation, panel read-only and the atomic write.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAnnouncementAdmin } from '../server/announcementAdmin.js';

const tmpdir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sp-announcement-admin-'));
const future = () => new Date(Date.now() + 86_400_000).toISOString();

/** A reader stub that records reloads; the real one is server/announcement.js. */
function reader(initial = null) {
  let current = initial;
  let reloads = 0;
  return {
    read: async () => current,
    set(value) { current = value; },
    get reloads() { return reloads; },
    async reload() { reloads += 1; current = initial; return current; },
  };
}

test('missing file: the editor shows the source and can create the notice atomically', async () => {
  const dir = tmpdir();
  const file = path.join(dir, 'announcement.json');
  const read = reader(null);
  const admin = createAnnouncementAdmin({ source: { mode: 'file' }, filePath: file, read, reload: read.reload });
  try {
    const empty = await admin.get();
    assert.equal(empty.shape, 'missing');
    assert.equal(empty.editable, true);
    assert.equal(empty.current, null);
    assert.equal(fs.existsSync(file), false, 'reading does not create the file');

    const saved = await admin.save({ enabled: true, title: '维护公告', text: '今晚 23:00 维护', displayMode: 'once', expiresAt: future() });
    assert.equal(saved.shape, 'legacy');
    assert.equal(saved.document.enabled, true);
    assert.equal(saved.document.title, '维护公告');
    assert.equal(read.reloads, 1, 'the reader cache is dropped');
    const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(onDisk.title, '维护公告');
    assert.equal(onDisk.displayMode, 'once');
    assert.match(onDisk.expiresAt, /Z$/);
    assert.ok(!fs.readdirSync(dir).some((name) => name.endsWith('.tmp')), 'no temp file left behind');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('disable writes {enabled:false}; invalid input is refused and leaves the old file alone', async () => {
  const dir = tmpdir();
  const file = path.join(dir, 'announcement.json');
  fs.writeFileSync(file, JSON.stringify({ enabled: true, title: '旧公告', text: '旧内容', expiresAt: future() }), 'utf8');
  const read = reader(null);
  const admin = createAnnouncementAdmin({ source: { mode: 'agent' }, filePath: file, read, reload: read.reload });
  try {
    await assert.rejects(
      admin.save({ enabled: true, title: 'x', text: 'y', expiresAt: new Date(Date.now() - 1000).toISOString() }),
      (error) => error.code === 'EXPIRED');
    await assert.rejects(
      admin.save({ enabled: true, title: '', text: 'y', expiresAt: future() }),
      (error) => error.code === 'INVALID_ANNOUNCEMENT');
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).title, '旧公告', 'a failed save changes nothing');

    const saved = await admin.save({ enabled: false });
    assert.deepEqual(saved.document, { enabled: false });
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { enabled: false });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a schedule document needs an explicit replace; panel sources are read-only', async () => {
  const dir = tmpdir();
  const file = path.join(dir, 'announcement.json');
  fs.writeFileSync(file, JSON.stringify({ announcements: [{ id: 'a', title: '旧日程', text: 'x', startAt: '2026-01-01T00:00:00+08:00', endAt: '2099-01-01T00:00:00+08:00' }] }), 'utf8');
  const read = reader(null);
  const admin = createAnnouncementAdmin({ source: { mode: 'file' }, filePath: file, read, reload: read.reload });
  try {
    const status = await admin.get();
    assert.equal(status.shape, 'schedule');
    await assert.rejects(admin.save({ enabled: true, title: '新公告', text: '正文', expiresAt: future() }),
      (error) => error.code === 'SCHEDULE_DOCUMENT');
    const saved = await admin.save({
      enabled: true, title: '新公告', text: '正文', expiresAt: future(), replaceSchedule: true,
    });
    assert.equal(saved.document.title, '新公告');
    assert.ok(!('announcements' in JSON.parse(fs.readFileSync(file, 'utf8'))), 'the schedule was explicitly replaced');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  const panel = createAnnouncementAdmin({
    source: { mode: 'panel', siteId: 'game' }, filePath: file, read: reader(null), reload: async () => null,
  });
  const page = await panel.get();
  assert.equal(page.editable, false);
  assert.equal(page.shape, 'external');
  await assert.rejects(panel.save({ enabled: false }),
    (error) => error.code === 'ANNOUNCEMENT_SOURCE_READONLY' && error.status === 409);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('公告列表：发布 / 修改 / 删除单条历史公告（legacy 文件须显式覆盖，坏数据不落盘）', async () => {
  const dir = tmpdir();
  const file = path.join(dir, 'announcement.json');
  fs.writeFileSync(file, JSON.stringify({ enabled: true, title: '旧单条', text: '旧内容', expiresAt: future() }), 'utf8');
  const read = reader(null);
  const admin = createAnnouncementAdmin({ source: { mode: 'agent' }, filePath: file, read, reload: read.reload });
  const iso = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
  try {
    // a legacy file is never converted silently
    await assert.rejects(admin.upsertEntry({ text: '新公告', startAt: iso(1), durationSeconds: 3600 }),
      (e) => e.code === 'LEGACY_DOCUMENT');
    const first = await admin.upsertEntry({ id: 'v3-2-5', title: 'v3.2.5 更新', text: '更新内容', startAt: iso(1), durationSeconds: 86_400, replaceSchedule: true });
    assert.equal(first.shape, 'schedule');
    assert.equal(read.reloads, 1, 'the reader cache is dropped');
    assert.deepEqual((await admin.entries()).map((e) => e.id), ['v3-2-5']);

    const second = await admin.upsertEntry({ id: 'v3-2-6', title: 'v3.2.6 预告', text: '预告', startAt: iso(2), durationSeconds: 86_400 });
    assert.deepEqual((await admin.entries()).map((e) => e.id), ['v3-2-6', 'v3-2-5'], 'newest first');

    // editing by id replaces the entry, it does not add a second one
    await admin.upsertEntry({ id: 'v3-2-5', title: 'v3.2.5 更新（修订）', text: '改好的内容', startAt: iso(1), durationSeconds: 86_400 });
    const edited = (await admin.entries()).find((e) => e.id === 'v3-2-5');
    assert.equal(edited.title, 'v3.2.5 更新（修订）');
    assert.equal(edited.text, '改好的内容');
    assert.equal((await admin.entries()).length, 2);

    // a bad entry is refused by the schedule parser and the file is left alone
    const before = fs.readFileSync(file, 'utf8');
    await assert.rejects(admin.upsertEntry({ id: 'bad', text: 'x', startAt: 'not-a-date', durationSeconds: 60 }),
      (e) => e.code === 'INVALID_ANNOUNCEMENT');
    assert.equal(fs.readFileSync(file, 'utf8'), before, 'nothing written');

    // 删除历史公告
    const gone = await admin.deleteEntry('v3-2-6');
    assert.equal(gone.removed, 'v3-2-6');
    assert.deepEqual((await admin.entries()).map((e) => e.id), ['v3-2-5']);
    await assert.rejects(admin.deleteEntry('nope'), (e) => e.code === 'ANNOUNCEMENT_NOT_FOUND');
    assert.ok(!fs.readdirSync(dir).some((name) => name.endsWith('.tmp')), 'no temp file left behind');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

