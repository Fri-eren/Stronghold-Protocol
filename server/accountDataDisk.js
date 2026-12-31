// Atomic batches for account data. The snapshot's batch number makes cleanup safe to interrupt.
import fs from 'node:fs/promises';
import path from 'node:path';

const BATCH_NAME = /^(\d+)\.json$/;
const COMPACT_AFTER = 128;
const TABLES = ['accounts', 'likes', 'likesTotals'];
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const readJson = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
const ifMissing = (error, fallback) => {
  if (error.code !== 'ENOENT') throw error;
  return fallback;
};

async function writeAtomic(file, content) {
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, content, { mode: 0o600, flush: true });
  await fs.rename(tmp, file);
}

/** Yield between chunks so infrequent compaction does not stringify every account in one event-loop turn. */
function* snapshotChunks(doc, batch) {
  yield `{"v":${doc.v},"batch":${batch}`;
  for (const table of TABLES) {
    let chunk = `,"${table}":{`;
    let delimiter = '';
    for (const key of Object.keys(doc[table])) {
      chunk += `${delimiter}${JSON.stringify(key)}:${JSON.stringify(doc[table][key])}`;
      delimiter = ',';
      if (chunk.length >= 64 * 1024) {
        yield chunk;
        chunk = '';
      }
    }
    yield `${chunk}}`;
  }
  yield '}\n';
}

export function createAccountDataDisk(file, log, compactAfter = COMPACT_AFTER) {
  const dir = `${file}.changes`;
  let batch = 0;
  let checkpoint = 0;
  let compactAt = compactAfter;

  const list = async () => (await fs.readdir(dir).catch((err) => ifMissing(err, [])))
    .map((name) => ({ name, id: Number(BATCH_NAME.exec(name)?.[1]) }))
    .filter(({ id }) => Number.isSafeInteger(id) && id > 0)
    .sort((a, b) => a.id - b.id);

  return {
    async load() {
      const raw = await readJson(file).catch((err) => ifMissing(err, undefined));
      if (raw !== undefined && !isObject(raw)) throw new Error('Invalid account-data snapshot');
      if (raw && Object.hasOwn(raw, 'batch') && (!Number.isSafeInteger(raw.batch) || raw.batch < 0)) {
        throw new Error('Invalid account-data checkpoint');
      }
      checkpoint = Number.isSafeInteger(raw?.batch) ? raw.batch : 0;
      batch = checkpoint;
      const batches = await list();
      if (raw === undefined && !batches.length) return null;
      const doc = raw === undefined ? { v: 2, likesTotals: Object.create(null) } : { ...raw };
      // Null prototypes also allow arbitrary record IDs to be used as dictionary keys.
      for (const table of TABLES) {
        if (isObject(raw?.[table])) doc[table] = Object.assign(Object.create(null), raw[table]);
        else if (raw) delete doc[table];
      }
      for (const { name, id } of batches) {
        if (id <= checkpoint) continue;
        if (id !== batch + 1) throw new Error(`Missing account-data batch ${batch + 1}`);
        const change = await readJson(path.join(dir, name));
        if (change?.v !== 1 || TABLES.some((table) => !isObject(change[table]))) {
          throw new Error(`Invalid account-data batch ${name}`);
        }
        for (const table of TABLES) {
          for (const [key, value] of Object.entries(change[table] || {})) {
            const target = doc[table] ??= Object.create(null);
            if (value === null) delete target[key];
            else target[key] = table === 'accounts' ? { ...target[key], ...value } : value;
          }
        }
        batch = id;
      }
      compactAt = Math.max(batch + 1, checkpoint + compactAfter);
      return doc;
    },
    async snapshot(doc) {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await writeAtomic(file, snapshotChunks(doc, batch));
      checkpoint = batch;
      compactAt = batch + compactAfter;
      try {
        for (const { name, id } of await list()) {
          if (id <= checkpoint) await fs.unlink(path.join(dir, name));
        }
      } catch (err) { log.error?.('[account-data] cannot clean up compacted batches', err); }
    },
    async write(change, capture) {
      const doc = batch + 1 >= compactAt ? capture() : null;
      await fs.mkdir(dir, { recursive: true, mode: 0o700 });
      await writeAtomic(path.join(dir, `${batch + 1}.json`), `${JSON.stringify({ v: 1, ...change })}\n`);
      batch++;
      if (doc) {
        compactAt = batch + compactAfter;
        try { await this.snapshot(doc); }
        catch (err) { log.error?.('[account-data] cannot compact batches', err); }
      }
    },
  };
}
