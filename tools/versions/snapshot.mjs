// tools/versions/snapshot.mjs — the saved data of a frozen official version (version build profiles, docs/DATA.md
// "Official versions (M0)").
//
// The mirror-built versions (第一期 / 第二期) are rebuilt from pinned Kengxxiao/ArknightsGameData commits. The third season
// has no such mirror: its tables were decoded from the local client's FlatBuffers (activity_table071163, level_*.bin)
// together with the user-supplied 干员数据 and a chain of import / repair tools, and a few of its records are still data
// work in progress. That build is therefore **frozen**: the 16 files a build writes (the 15 gameplay tables and the
// tuning copy) are saved here byte for byte with their SHA-256, and
//
//   node tools/build-data.mjs --version act3autochess@V3_1 --offline
//
// reproduces them (writing to data/versions/<slug>/ by default, or --out). The save is the version's save mechanism:
// after an intentional data change refresh it with `snapshot save`, and any accidental edit of the built files shows up
// in `snapshot verify` and in test/data-versions.test.js (which rebuilds into a temp dir and compares every byte).
//
//   node tools/versions/snapshot.mjs save <id> [--note <text>]   save data/versions/<slug>/ as the version's snapshot
//   node tools/versions/snapshot.mjs verify <id>                  compare the built directory with the snapshot
//   node tools/versions/snapshot.mjs restore <id>                 write the snapshot back into data/versions/<slug>/
//   node tools/versions/snapshot.mjs build <id> [--out <dir>]     write the snapshot to a directory (what --version does)
//   node tools/versions/snapshot.mjs list                         the frozen versions and their saved files
//
// The manifest also records the hashes of the inputs the snapshot was saved from (the client table, its level files and
// 干员数据), so a later client update can be told apart from an accidental data edit.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { VERSIONS, versionById } from '../../shared/versions.js';
import { loadProfile } from './profiles.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** The 15 files tools/build-data.mjs builds, plus the tuning copy every non-default version carries. */
export const SNAPSHOT_FILES = Object.freeze(['backups', 'bands', 'bonds', 'bosses', 'chess', 'choices', 'config', 'effects',
  'enemies', 'factions', 'garrisons', 'items', 'stages', 'tokens', 'waves', 'tuning']);
export const MANIFEST = 'manifest.json';
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** The directory of a frozen profile's snapshot (absolute), or null for a profile that is not frozen. */
export function snapshotDirOf(profile) {
  return profile?.build?.kind === 'frozen' && typeof profile.build.snapshot === 'string'
    ? path.resolve(ROOT, profile.build.snapshot) : null;
}

/** The manifest of a frozen profile (throws when it is missing or for another version). */
export function readManifest(profile) {
  const dir = snapshotDirOf(profile);
  if (!dir) throw new Error('not a frozen build (tools/versions/profiles.mjs: build: { kind: \'frozen\' })');
  const file = path.join(dir, MANIFEST);
  if (!fs.existsSync(file)) throw new Error(`missing snapshot manifest ${path.relative(ROOT, file)}`);
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (doc.version !== profile.id) throw new Error(`${path.relative(ROOT, file)}: version ${doc.version}, expected ${profile.id}`);
  if (!doc.files || typeof doc.files !== 'object') throw new Error(`${path.relative(ROOT, file)}: no files table`);
  return { doc, dir, file };
}

/** The hashes of the inputs a snapshot was saved from (client tables, level files and 干员数据); missing files are skipped. */
export function inputProvenance(root = ROOT) {
  const out = {};
  const add = (rel, abs) => {
    try { const buf = fs.readFileSync(abs); out[rel] = { sha256: sha256(buf), bytes: buf.length }; } catch { /* not installed here */ }
  };
  add('gamedata/client/excel/activity_table071163', path.join(root, '../gamedata/client/excel/activity_table071163'));
  const levels = path.join(root, '../gamedata/client/levels');
  try {
    const names = fs.readdirSync(levels).filter((n) => n.startsWith('level_act3autochess_') && n.endsWith('.bin')).sort();
    const h = createHash('sha256');
    for (const n of names) h.update(n).update('\0').update(fs.readFileSync(path.join(levels, n))).update('\0');
    out['gamedata/client/levels (act3autochess .bin)'] = { sha256: h.digest('hex'), files: names.length };
  } catch { /* not installed here */ }
  const gan = path.join(root, '../干员数据');
  try {
    const names = fs.readdirSync(gan).filter((n) => n.endsWith('.json')).sort();
    const h = createHash('sha256');
    for (const n of names) h.update(n).update('\0').update(fs.readFileSync(path.join(gan, n))).update('\0');
    out['干员数据 (*.json)'] = { sha256: h.digest('hex'), files: names.length };
  } catch { /* not installed here */ }
  return out;
}

/** The files a version's data directory must hold, checked before a save (a missing file would save a broken version). */
function checkDataDir(dir) {
  const missing = SNAPSHOT_FILES.filter((n) => !fs.existsSync(path.join(dir, `${n}.json`)));
  if (missing.length) throw new Error(`${path.relative(ROOT, dir)}: missing ${missing.map((n) => `${n}.json`).join(', ')}`);
  const extra = fs.readdirSync(dir).filter((n) => n.endsWith('.json') && !SNAPSHOT_FILES.includes(n.slice(0, -5)));
  if (extra.length) throw new Error(`${path.relative(ROOT, dir)}: ${extra.join(', ')} is not one of the ${SNAPSHOT_FILES.length} built files`);
}

/**
 * Save a frozen version's built directory as its snapshot (bytes verbatim + manifest). Idempotent: unchanged files are
 * rewritten with the same bytes, so only the manifest's date/inputs move.
 * @returns {{ dir: string, files: string[], changed: string[] }} changed: files whose hash differs from the old manifest
 */
export function saveSnapshot(profile, { sourceDir, note = null, saved = new Date().toISOString().slice(0, 10), tools = [] } = {}) {
  const dir = snapshotDirOf(profile);
  const entry = versionById(profile.id);
  if (!dir || !entry) throw new Error(`not a frozen version: ${profile.id}`);
  const from = path.resolve(sourceDir ?? path.join(ROOT, 'data', entry.dir));
  checkDataDir(from);
  const previous = fs.existsSync(path.join(dir, MANIFEST)) ? JSON.parse(fs.readFileSync(path.join(dir, MANIFEST), 'utf8')) : null;
  const changed = [];
  const files = {};
  fs.mkdirSync(dir, { recursive: true });
  for (const name of SNAPSHOT_FILES) {
    const file = `${name}.json`;
    const bytes = fs.readFileSync(path.join(from, file));
    const hash = sha256(bytes);
    if (previous?.files?.[file]?.sha256 !== hash) changed.push(file);
    fs.writeFileSync(path.join(dir, file), bytes);
    files[file] = { sha256: hash, bytes: bytes.length };
  }
  const doc = {
    v: 1,
    version: profile.id,
    season: profile.season,
    saved,
    note: note ?? previous?.note ?? 'Saved decode of the local client (see data/versions/<slug>/README.md).',
    files: Object.fromEntries(Object.keys(files).sort().map((k) => [k, files[k]])),
    inputs: inputProvenance(),
    tools,
  };
  fs.writeFileSync(path.join(dir, MANIFEST), JSON.stringify(doc, null, 2) + '\n');
  return { dir, files: Object.keys(files), changed };
}

/** Compare a built directory with the snapshot: missing / changed / extra files (empty = identical). */
export function verifySnapshot(profile, { dataDir } = {}) {
  const { doc, dir } = readManifest(profile);
  const entry = versionById(profile.id);
  const dirToCheck = path.resolve(dataDir ?? path.join(ROOT, 'data', entry.dir));
  const problems = [];
  for (const [file, want] of Object.entries(doc.files)) {
    const built = path.join(dirToCheck, file);
    const saved = path.join(dir, file);
    if (!fs.existsSync(saved)) { problems.push(`${file}: missing from the snapshot`); continue; }
    const savedBytes = fs.readFileSync(saved);
    if (sha256(savedBytes) !== want.sha256) { problems.push(`${file}: the snapshot file does not match its manifest`); continue; }
    if (!fs.existsSync(built)) { problems.push(`${file}: missing from ${path.relative(ROOT, dirToCheck)}`); continue; }
    if (!fs.readFileSync(built).equals(savedBytes)) problems.push(`${file}: ${path.relative(ROOT, dirToCheck)} differs from the saved version`);
  }
  if (fs.existsSync(dirToCheck)) {
    for (const n of fs.readdirSync(dirToCheck)) {
      if (n.endsWith('.json') && !doc.files[n]) problems.push(`${n}: not part of the saved version`);
    }
  }
  return { ok: problems.length === 0, problems, manifest: doc, dir };
}

/** Write the snapshot into a directory (the built version): every byte is checked against the manifest first. */
export function materializeSnapshot(profile, out) {
  const { doc, dir } = readManifest(profile);
  const errors = [];
  const texts = {};
  for (const [file, want] of Object.entries(doc.files)) {
    const bytes = fs.readFileSync(path.join(dir, file));
    if (bytes.length !== want.bytes || sha256(bytes) !== want.sha256) { errors.push(`${file}: the snapshot file does not match its manifest`); continue; }
    texts[file] = bytes;
  }
  // a snapshot directory may hold a manifest only: anything else is an input mistake
  for (const n of fs.readdirSync(dir)) {
    if (n !== MANIFEST && !doc.files[n]) errors.push(`${n}: not part of the snapshot manifest`);
  }
  if (errors.length) return { errors, written: false, out: null, manifest: doc };
  fs.mkdirSync(out, { recursive: true });
  for (const [file, bytes] of Object.entries(texts)) {
    const dest = path.join(out, file);
    const tmp = `${dest}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, bytes);
    fs.renameSync(tmp, dest);
  }
  return { errors, written: true, out, manifest: doc };
}

/** The build-data.mjs entry of a frozen version: reproduce the saved bytes (report like the regular build's). */
export async function frozenBuild({ profile, out, report, quiet = false, log = (...a) => { if (!quiet) console.log(...a); } }) {
  const t0 = Date.now();
  const { doc, dir } = readManifest(profile);
  const result = materializeSnapshot(profile, out);
  const counts = {};
  const sizes = {};
  let totalBytes = 0;
  for (const [file, want] of Object.entries(doc.files)) {
    sizes[file.slice(0, -5)] = want.bytes;
    totalBytes += want.bytes;
    try {
      const rec = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      counts[file.slice(0, -5)] = rec && typeof rec === 'object' && !Array.isArray(rec) ? Object.keys(rec).length : Array.isArray(rec) ? rec.length : 1;
    } catch { /* the manifest hash already rejected a broken file */ }
  }
  const errors = result.errors;
  const body = {
    build: 'frozen',
    version: profile.id,
    snapshot: path.relative(ROOT, dir).split(path.sep).join('/'),
    saved: doc.saved,
    out: result.out,
    written: result.written,
    counts,
    sizes,
    totalBytes,
    warnings: [],
    errors,
  };
  if (report) {
    fs.mkdirSync(path.dirname(report), { recursive: true });
    fs.writeFileSync(report, JSON.stringify(body, null, 2));
  }
  if (result.written) log(`wrote ${Object.keys(doc.files).length} saved files to ${result.out} (${(totalBytes / 1024 / 1024).toFixed(2)} MB) in ${Date.now() - t0} ms`);
  if (errors.length) {
    console.error(`${errors.length} error(s):`);
    for (const e of errors) console.error(`  x ${e}`);
    console.error(`integrity errors: ${result.out ?? out} left unchanged`);
    return 1;
  }
  return 0;
}

// ---------------------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------------------

async function main() {
  const [cmd, idArg, ...rest] = process.argv.slice(2);
  const flag = (name, fallback = null) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] ?? fallback : fallback; };
  const ids = VERSIONS.map((v) => v.id);
  const frozen = async (id) => {
    if (!id) throw new Error(`usage: node tools/versions/snapshot.mjs <save|verify|restore|build|list> <id> [--out <dir>]
valid ids: ${ids.join(', ')}`);
    const { profile } = await loadProfile(id);
    if (profile.build?.kind !== 'frozen') throw new Error(`${id} is not a frozen build`);
    return profile;
  };
  switch (cmd) {
    case 'save': {
      const profile = await frozen(idArg);
      const result = saveSnapshot(profile, { note: flag('--note') });
      console.log(`saved ${result.files.length} files to ${path.relative(ROOT, result.dir)}${result.changed.length ? ` (${result.changed.length} changed: ${result.changed.join(', ')})` : ' (unchanged)'}`);
      return;
    }
    case 'verify': {
      const profile = await frozen(idArg);
      const result = verifySnapshot(profile);
      if (result.ok) { console.log(`${profile.id}: the built data matches the saved version byte for byte`); return; }
      console.error(`${profile.id}: ${result.problems.length} difference(s)`);
      for (const p of result.problems.slice(0, 40)) console.error(`  x ${p}`);
      process.exitCode = 1;
      return;
    }
    case 'restore': {
      const profile = await frozen(idArg);
      const entry = versionById(profile.id);
      const target = path.join(ROOT, 'data', entry.dir);
      const result = materializeSnapshot(profile, target);
      if (result.errors.length) { for (const e of result.errors) console.error(`  x ${e}`); process.exitCode = 1; return; }
      console.log(`restored ${Object.keys(result.manifest.files).length} files into ${path.relative(ROOT, target)}`);
      return;
    }
    case 'build': {
      const profile = await frozen(idArg);
      const out = flag('--out') ?? path.join(ROOT, 'data', versionById(profile.id).dir);
      process.exitCode = await frozenBuild({ profile, out, report: null });
      return;
    }
    case 'list': {
      for (const v of VERSIONS) {
        const { profile } = await loadProfile(v.id);
        if (profile.build?.kind !== 'frozen') continue;
        const { doc } = readManifest(profile);
        console.log(`${v.id}: ${Object.keys(doc.files).length} files, saved ${doc.saved}, ${path.relative(ROOT, snapshotDirOf(profile)).split(path.sep).join('/')}`);
      }
      return;
    }
    default:
      throw new Error('usage: node tools/versions/snapshot.mjs <save|verify|restore|build|list> <id> [--out <dir>]');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  await main().catch((e) => { console.error('snapshot failed:', e && e.message ? e.message : e); process.exitCode = 2; });
}
