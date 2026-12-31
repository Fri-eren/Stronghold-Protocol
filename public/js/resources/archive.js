// Adapted from xinhai-ai/Stronghold-Protocol (GPL-3.0-or-later), commit 5d8e91e.
// Lazy ZIP support. Packages describe bytes, never executable code or trusted cache index records.
// Only the CURRENT server manifest can authorize an imported resource; old packages may contribute unchanged files.
import { BlobReader, BlobWriter, ZipReader, ZipWriter, ZipWriterStream } from '../../vendor/zip.module.js';
import { Crc32 } from '../../vendor/zip-crc32.module.js';
import { CONTENT_HASH_RE, MAX_FILE_BYTES, checkAbort, exportScopeCards, isResourceUrl, RESOURCE_PACK_MAX_BYTES } from './common.js';
import { Sha1Stream } from './sha1Stream.js';
import { resourceDigests, verifyResourceBytes } from './integrity.js';
import { ResourceZipReader } from './zipReader.js';
import { canonicalResourceUrl, resourceIdentity } from '../../../shared/resourcePaths.js';
import { t } from '../../../shared/i18n.js';

export const ARCHIVE_MANIFEST = 'stronghold-resources.json';
export const MAX_ARCHIVE_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 32 * 1024 * 1024;
const MAX_FILES = 50000;
const OPTIONS = { useWebWorkers: false };

/** Stable resource identity across origins/CDN prefixes; only current manifest URLs are ever cache destinations. */
export function resourcePath(url) {
  if (!isResourceUrl(url)) throw new Error('资源路径无效');
  const identity = resourceIdentity(url);
  if (!identity || !/^\/(?:assets|fonts)\//.test(identity)) throw new Error('资源路径无效');
  return canonicalResourceUrl(identity);
}

/** Enforce the limit on actual decompressed bytes as well as untrusted central-directory sizes. */
async function extract(entry, limit, signal, source, timings) {
  checkAbort(signal);
  if (entry.encrypted || !Number.isSafeInteger(entry.uncompressedSize) || entry.uncompressedSize > limit) {
    throw new Error(`ZIP 文件大小超限或已加密：${entry.filename}`);
  }
  if (entry.compressionMethod === 0) {
    if (entry.compressedSize !== entry.uncompressedSize || !Number.isInteger(entry.crc32) || entry.crc32 < 0 || entry.crc32 > 0xffffffff) {
      throw new Error(`ZIP 文件大小或 CRC 无效：${entry.filename}`);
    }
    // zip.js supplies a validated offset; retain its local-header/descriptor/bounds/overlap checks without its
    // stream-copy pipeline. The body reads reuse shared file blocks and the library's existing CRC implementation.
    let start = performance.now();
    try { await entry.getData(null, { ...OPTIONS, signal, checkOverlappingEntryOnly: true }); }
    finally { if (timings) timings.metadataMs += performance.now() - start; }
    const offset = entry.localDirectory?.dataOffset;
    if (!Number.isSafeInteger(offset) || offset < 0 || offset + entry.uncompressedSize > source.size) {
      throw new Error(`ZIP 文件边界无效：${entry.filename}`);
    }
    checkAbort(signal);
    start = performance.now();
    let bytes;
    try { bytes = await source.readUint8Array(offset, entry.uncompressedSize); }
    finally { if (timings) timings.bodyReadMs += performance.now() - start; }
    checkAbort(signal);
    if (bytes.byteLength !== entry.uncompressedSize) throw new Error(`ZIP 文件不完整：${entry.filename}`);
    start = performance.now();
    const crc = new Crc32();
    let yieldAt = start + 12;
    try {
      for (let i = 0; i < bytes.byteLength; i += 1024 * 1024) {
        checkAbort(signal);
        crc.append(bytes.subarray(i, i + 1024 * 1024));
        if (performance.now() >= yieldAt && globalThis.document?.visibilityState === 'visible') {
          await new Promise((resolve) => setTimeout(resolve, 0));
          yieldAt = performance.now() + 12;
        }
      }
    } finally { if (timings) timings.crcMs += performance.now() - start; }
    checkAbort(signal);
    if ((crc.get() >>> 0) !== entry.crc32) throw new Error(`ZIP CRC 校验失败：${entry.filename}`);
    if (timings) timings.storedFiles++;
    return bytes;
  }
  const bytes = new Uint8Array(entry.uncompressedSize);
  let size = 0;
  await entry.getData(new WritableStream({
    write(chunk) {
      checkAbort(signal);
      size += chunk.byteLength;
      if (size > limit || size > entry.uncompressedSize) throw new Error(`ZIP 解压大小超限：${entry.filename}`);
      bytes.set(chunk, size - chunk.byteLength);
    },
  }), { ...OPTIONS, signal, checkSignature: true, checkOverlappingEntry: true });
  if (size !== entry.uncompressedSize) throw new Error(`ZIP 文件不完整：${entry.filename}`);
  return bytes;
}

// One package per export range: a whole install is close to the 2 GiB package limit, and a phone should never be asked
// to build or parse a single blob that large (docs/ASSETS.md). `scope` picks an export preset (`essential` / `daily` /
// `full`) or one legacy card; omitting it exports everything. `writable` streams the ZIP straight into a file the page
// opened (File System Access), so a complete install needs no second 1.3 GiB blob in memory or on disk.
export async function exportResourceZip(store, { scope, signal, onProgress, writable = null } = {}) {
  const sink = writable ? streamSink(writable, signal) : blobSink();
  /** Which step is running, so a bare browser rejection still names the resource or phase that produced it. */
  let stage = t('读取缓存状态');
  try {
    checkAbort(signal);
    const status = await store.status();
    stage = t('读取缓存列表');
    const read = await store.entryReader();
    const cached = await store.cachedKeys();
    const cards = exportScopeCards(scope);
    // Game requests also populate the cards, without updating the page-owned index. Recover those bytes by digest;
    // an unindexed older version is simply unavailable, while an indexed current file failing verification is damage.
    const files = store.files.filter((f) => (!cards || cards.includes(store.scopeOf(f))) && store.eligible(f)
      && (status.present.has(store.keyOf(f.url)) || (CONTENT_HASH_RE.test(f.hash || '') && cached.has(store.keyOf(f.url)))));
    // A range this build does not know (an older page with a newer panel, a hand-made scope) covers no card at all: say
    // so instead of the misleading "nothing is cached", which sends the player looking for a cache problem that is not there.
    if (Array.isArray(cards) && !cards.length) throw new Error(`未知的导出范围：${String(scope)}`);
    // Imported optional files are not in this deployment's manifest, but they are in the extras cache: an imported full
    // package must be exportable again. Only ranges that cover an optional card include them (the essential range stays
    // the server's own set); a scope-less export keeps the old "everything cached" meaning.
    const everything = !Array.isArray(cards);
    const optionalCards = everything || cards.some((card) => card === 'voice' || card === 'skin' || card === 'fx');
    const extras = optionalCards && typeof store.extrasReader === 'function'
      ? await store.extrasReader()
      : { files: [], read: null };
    const extraFiles = extras.files.filter((file) => everything || cards.includes(file.scope));
    if (!files.length && !extraFiles.length) throw new Error('没有已缓存的资源，请先预载或导入资源');
    const rows = [];
    const paths = new Map();
    const totalFiles = files.length + extraFiles.length;
    let total = 0;
    let done = 0;
    onProgress?.({ phase: 'export', done: 0, total: totalFiles });
    for (const file of files) {
      checkAbort(signal);
      stage = t('读取 {url}', { url: file.url });
      const response = await read(store.keyOf(file.url), store.shardName(file));
      if (!response || response.type === 'opaque' || !response.ok) {
        if (status.present.has(store.keyOf(file.url))) throw new Error('缓存资源不可读取，请重新预载');
        onProgress?.({ phase: 'export', done: ++done, total: totalFiles });
        continue;
      }
      const chunks = [];
      let size = 0;
      await response.body.pipeTo(new WritableStream({ write(chunk) {
        checkAbort(signal);
        size += chunk.byteLength;
        if (size > MAX_FILE_BYTES) throw new Error(`资源大小超限：${file.url}`);
        chunks.push(chunk);
      } }), { signal });
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      stage = t('校验 {url}', { url: file.url });
      const digest = await resourceDigests(bytes);
      checkAbort(signal);
      if (CONTENT_HASH_RE.test(file.hash || '') && digest.hash !== file.hash) {
        if (status.present.has(store.keyOf(file.url))) throw new Error(`缓存资源校验失败，请清理后重新预载：${file.url}`);
        onProgress?.({ phase: 'export', done: ++done, total: totalFiles });
        continue;
      }
      const url = resourcePath(file.url);
      const previous = paths.get(url);
      if (previous && previous !== digest.sha1) throw new Error(`同一资源存在不同内容，无法导出：${url}`);
      if (!previous) {
        if (rows.length >= MAX_FILES) throw new Error('资源包文件数量超限');
        total += bytes.byteLength;
        if (total > MAX_ARCHIVE_BYTES - MAX_MANIFEST_BYTES) throw new Error('资源包超过 2 GiB，请减少预载资源后导出');
        const path = `resources/${rows.length}`;
        rows.push({ path, url, hash: digest.hash, sha1: digest.sha1, size: bytes.byteLength });
        paths.set(url, digest.sha1);
        stage = t('写入 {url}', { url: file.url });
        await sink.add(path, bytes, signal);
      }
      onProgress?.({ phase: 'export', done: ++done, total: totalFiles });
    }
    // Imported optional resources: read from the extras cache and hash them here (their manifest row is this digest).
    for (const file of extraFiles) {
      checkAbort(signal);
      stage = t('读取 {url}', { url: file.url });
      const response = extras.read ? await extras.read(file.key) : null;
      if (!response || response.type === 'opaque' || !response.ok) {
        onProgress?.({ phase: 'export', done: ++done, total: totalFiles });
        continue;
      }
      const chunks = [];
      let size = 0;
      await response.body.pipeTo(new WritableStream({ write(chunk) {
        checkAbort(signal);
        size += chunk.byteLength;
        if (size > MAX_FILE_BYTES) throw new Error(`资源大小超限：${file.url}`);
        chunks.push(chunk);
      } }), { signal });
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      stage = t('校验 {url}', { url: file.url });
      const digest = await resourceDigests(bytes);
      checkAbort(signal);
      const url = resourcePath(file.url);
      const previous = paths.get(url);
      if (previous && previous !== digest.sha1) throw new Error(`同一资源存在不同内容，无法导出：${url}`);
      if (!previous) {
        if (rows.length >= MAX_FILES) throw new Error('资源包文件数量超限');
        total += bytes.byteLength;
        if (total > MAX_ARCHIVE_BYTES - MAX_MANIFEST_BYTES) throw new Error('资源包超过 2 GiB，请减少预载资源后导出');
        const path = `resources/${rows.length}`;
        rows.push({ path, url, hash: digest.hash, sha1: digest.sha1, size: bytes.byteLength });
        paths.set(url, digest.sha1);
        stage = t('写入 {url}', { url: file.url });
        await sink.add(path, bytes, signal);
      }
      onProgress?.({ phase: 'export', done: ++done, total: totalFiles });
    }
    if (!rows.length) throw new Error('没有已缓存的当前资源，请先预载或导入资源');
    stage = t('生成清单');
    const manifest = new TextEncoder().encode(JSON.stringify({ format: 'stronghold-resource-zip', version: 2,
      resourceVersion: store.manifest.version, files: rows }));
    if (manifest.byteLength > MAX_MANIFEST_BYTES) throw new Error('资源包清单过大');
    if (total + manifest.byteLength > MAX_ARCHIVE_BYTES) throw new Error('资源包超过 2 GiB');
    await sink.add(ARCHIVE_MANIFEST, manifest, signal);
    stage = t('生成 ZIP');
    const output = await sink.finish();
    if ((output.blob?.size ?? total) > MAX_ARCHIVE_BYTES) throw new Error('资源包超过 2 GiB');
    return { ...output, count: rows.length, version: store.manifest.version, size: output.blob?.size ?? total + manifest.byteLength };
  } catch (err) {
    // The partial ZIP never escapes: a Blob is discarded, a saved file is aborted rather than committed truncated.
    await sink.abort().catch(() => {});
    throw stageError(stage, err);
  }
}

/** A browser write can reject with no reason at all (`undefined`): keep the failing step in the message nonetheless. */
function stageError(stage, err) {
  if (err && typeof err.message === 'string' && err.message) return err;
  const detail = err === undefined ? 'undefined' : err === null ? 'null' : (err?.name || String(err));
  return new Error(t('资源包导出在「{stage}」阶段失败（{detail}）', { stage, detail }), { cause: err });
}

/** The in-memory destination of the download link (small packages, browsers without the File System Access API). */
function blobSink() {
  const writer = new ZipWriter(new BlobWriter('application/zip'), { ...OPTIONS, level: 0 });
  return {
    async add(path, bytes, signal) { await writer.add(path, new BlobReader(new Blob([bytes])), { signal }); },
    async finish() { return { blob: await writer.close() }; },
    async abort() { await writer.close().catch(() => {}); },
  };
}

/** A caller-supplied stream (a saved file): the ZIP never exists as one blob, so its size is bounded by the disk. */
function streamSink(writable, signal) {
  const zip = new ZipWriterStream({ ...OPTIONS, level: 0 });
  const stop = new AbortController();
  const relay = () => stop.abort(signal?.reason ?? new DOMException(t('导出已取消'), 'AbortError'));
  if (signal?.aborted) relay(); else signal?.addEventListener('abort', relay, { once: true });
  let failure = null;
  const settled = zip.readable.pipeTo(writable, { signal: stop.signal }).catch((err) => { failure = err; });
  const detach = () => signal?.removeEventListener('abort', relay);
  return {
    async add(path, bytes, addSignal) {
      checkAbort(addSignal);
      const entry = zip.writable(path).getWriter();
      try { await entry.write(bytes); await entry.close(); }
      catch (err) { await entry.abort(err).catch(() => {}); throw err; }
      checkAbort(addSignal);
    },
    async finish() {
      detach();
      await zip.close();
      await settled;
      if (failure) throw failure;
      return {};
    },
    async abort() {
      detach();
      stop.abort(new DOMException(t('导出已取消'), 'AbortError'));
      await settled;
      await zip.close().catch(() => {});
    },
  };
}

export async function importResourceZip(store, blob, { signal, onProgress, onDiagnostics, onPlan, concurrency = 4 } = {}) {
  if (!blob || typeof blob.slice !== 'function' || !Number.isSafeInteger(blob.size) || blob.size > MAX_ARCHIVE_BYTES) {
    throw new Error('请选择不超过 2 GiB 的资源 ZIP 包');
  }
  if (!globalThis.crypto?.subtle) throw new Error('当前浏览器不支持资源校验');
  const source = new ResourceZipReader(blob, signal);
  const reader = new ZipReader(source, { ...OPTIONS, checkSignature: true });
  try {
    const entries = new Map();
    let total = 0;
    for await (const entry of reader.getEntriesGenerator()) {
      checkAbort(signal);
      if (entries.size >= MAX_FILES + 1) throw new Error('ZIP 文件数量超限');
      if (entries.has(entry.filename)) throw new Error('ZIP 包包含重复路径');
      if (entry.directory || entry.encrypted || (entry.filename !== ARCHIVE_MANIFEST && !/^resources\/\d{1,5}$/.test(entry.filename))) {
        throw new Error(`ZIP 包包含无效路径或加密文件：${entry.filename}`);
      }
      const limit = entry.filename === ARCHIVE_MANIFEST ? MAX_MANIFEST_BYTES : MAX_FILE_BYTES;
      if (!Number.isSafeInteger(entry.uncompressedSize) || entry.uncompressedSize < 0 || entry.uncompressedSize > limit) {
        throw new Error('ZIP 解压大小超限');
      }
      total += entry.uncompressedSize;
      if (total > MAX_ARCHIVE_BYTES) throw new Error('ZIP 解压总大小超限');
      entries.set(entry.filename, entry);
    }
    const manifestEntry = entries.get(ARCHIVE_MANIFEST);
    if (!manifestEntry) throw new Error('ZIP 包缺少预载资源清单，请使用本功能导出的资源包');
    const doc = JSON.parse(new TextDecoder().decode(await extract(manifestEntry, MAX_MANIFEST_BYTES, signal, source)));
    if (doc?.format !== 'stronghold-resource-zip' || (doc.version !== 1 && doc.version !== 2) || !Array.isArray(doc.files)
      || doc.files.length > MAX_FILES || !doc.files.length) throw new Error('资源包清单格式不受支持');
    if (entries.size !== doc.files.length + 1) throw new Error('资源包清单与文件数量不一致');

    const paths = new Set();
    const urls = new Set();
    for (const row of doc.files) {
      if (!row || typeof row.path !== 'string' || !/^resources\/\d{1,5}$/.test(row.path) || paths.has(row.path)
        || typeof row.url !== 'string' || resourcePath(row.url) !== canonicalResourceUrl(row.url) || urls.has(resourcePath(row.url))
        || typeof row.hash !== 'string' || !CONTENT_HASH_RE.test(row.hash)
        || (doc.version === 1 ? typeof row.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(row.sha256)
          : typeof row.sha1 !== 'string' || !/^[0-9a-f]{40}$/.test(row.sha1) || row.sha1.slice(0, 12) !== row.hash)
        || !Number.isSafeInteger(row.size) || row.size < 0 || row.size > MAX_FILE_BYTES
        || entries.get(row.path)?.uncompressedSize !== row.size) throw new Error('资源包清单条目无效或缺少文件');
      paths.add(row.path);
      urls.add(resourcePath(row.url));
    }

    // A package row is authorized by the manifest's own content fingerprint (the strong case) or, on a deployment whose
    // manifest only carries the synthetic `syn-…` server hash (no content digest was ever published for that file), by
    // canonical path plus exact known size. The package's full SHA-1 is still verified before a byte is written, so the
    // fallback trusts exactly what such a deployment already trusts: the bytes its own server served.
    const available = new Map(doc.files.map((row) => [resourcePath(row.url), row]));
    /** @type {{ file: any, row: any }[]} */
    const compatible = [];
    for (const file of store.files) {
      if (!store.eligible(file)) continue;
      const row = available.get(resourcePath(file.url));
      if (!row) continue;
      if (CONTENT_HASH_RE.test(file.hash || '')) {
        // A published content digest is authoritative: another digest is other content, whatever the size says.
        if (row.hash !== file.hash || (file.size != null && file.size !== row.size)) continue;
      } else if (!(Number.isSafeInteger(file.size) && file.size === row.size)) {
        // No digest and no exact size to compare: refuse rather than write the bytes under an entry nothing can vouch for.
        continue;
      }
      compatible.push({ file, row });
    }
    const currentPaths = new Map();
    for (const file of store.files) {
      const key = resourcePath(file.url);
      if (!currentPaths.has(key)) currentPaths.set(key, []);
      currentPaths.get(key).push(file);
    }
    // A deployment that publishes 必备资源 only (SP_RESOURCE_TIERS) marks its manifest `restricted`; it no longer lists
    // skins, voices or effects. A package exported on a full deployment would drop them as "removed"; keep them for this
    // device instead — served to the game from EXTRAS_CACHE, never counted as preloaded or authorized by the manifest,
    // and exported again by the ranges that cover an optional card (docs/ASSETS.md, docs/DEPLOY.md).
    const allowExtras = store.manifest?.restricted === true;
    const extras = allowExtras ? doc.files.filter((row) => !currentPaths.has(resourcePath(row.url))) : [];
    const extraRows = new Set(extras);
    const skipReasons = { removed: 0, fingerprint: 0, changed: 0, size: 0, oversized: 0 };
    const matched = new Set(compatible.map(({ file }) => resourcePath(file.url)));
    for (const row of doc.files) {
      const key = resourcePath(row.url);
      if (matched.has(key)) continue;
      const current = currentPaths.get(key);
      if (!current) { if (!extraRows.has(row)) skipReasons.removed++; }
      else if (!current.some((f) => store.eligible(f))) skipReasons.oversized++;
      else if (current.some((f) => CONTENT_HASH_RE.test(f.hash || ''))) {
        if (current.some((f) => f.hash === row.hash)) skipReasons.size++;
        else skipReasons.changed++;
      } else if (!current.some((f) => Number.isSafeInteger(f.size))) skipReasons.fingerprint++;
      else skipReasons.size++;
    }
    const existing = await store.status();
    const additional = new Map(compatible.filter(({ file }) => !existing.present.has(store.keyOf(file.url)))
      .map(({ file, row }) => [store.keyOf(file.url), row.size]));
    await onPlan?.({ packageCount: doc.files.length, compatible: compatible.length, skipReasons,
      requiredBytes: [...additional.values()].reduce((sum, size) => sum + size, 0) });
    checkAbort(signal);
    const destinations = new Map();
    for (const { file, row } of compatible) {
      if (!destinations.has(row)) destinations.set(row, []);
      destinations.get(row).push(file);
    }
    const timings = { readMs: 0, hashMs: 0, metadataMs: 0, bodyReadMs: 0, crcMs: 0, storedFiles: 0,
      files: doc.files.length, formatVersion: doc.version };
    /** Extract one package entry and verify it against its row (the proof keeps the bytes for the cache write). */
    const verifier = (row) => async () => {
      let start = performance.now();
      let bytes;
      try { bytes = await extract(entries.get(row.path), MAX_FILE_BYTES, signal, source, timings); }
      finally { timings.readMs += performance.now() - start; }
      start = performance.now();
      try { return await verifyResourceBytes(bytes, row, doc.version); }
      catch (err) {
        if (err.message === '资源包校验失败') throw new Error(`资源包校验失败：${row.url}`, { cause: err });
        throw err;
      } finally { timings.hashMs += performance.now() - start; }
    };
    // A descriptor starts reading only after the store reserves its bounded slot. Large resources are exclusive.
    // Side-loaded extras are verified and written by importExtras() below, not through the preload card pipeline.
    const candidates = function* () {
      for (const row of doc.files) {
        if (extraRows.has(row)) continue;
        yield { files: destinations.get(row) || [], size: row.size, hash: row.hash, verify: verifier(row) };
      }
    };
    const outcome = await store.importEntries(candidates(), {
      signal, concurrency,
      onProgress: ({ processed, file, getStatus }) => onProgress?.({ phase: 'import', done: processed,
        total: doc.files.length, file, getStatus }),
      onDiagnostics: (metrics) => onDiagnostics?.({ ...timings, ...metrics, ...source.timings }),
    });
    const extraOutcome = extras.length
      ? await store.importExtras(extras.map((row) => ({ url: row.url, hash: row.hash, size: row.size, verify: verifier(row) })), { signal })
      : { imported: 0, already: 0 };
    const compatiblePaths = new Set(compatible.map(({ file }) => resourcePath(file.url)));
    return { ...outcome, skipReasons, packageCount: doc.files.length, compatible: compatible.length,
      extras: extraOutcome, extrasPackage: extras.length,
      skippedPackage: doc.files.length - compatiblePaths.size - extras.length };
  } finally {
    await reader.close();
  }
}

// ---- 部署端分包（取自 xinhai 的 archive.js）：逐条流式读取、校验整包指纹后交给 store 导入 ----
class PackStreamReader {
  constructor(stream, { signal, onProgress, maxBytes } = {}) {
    this.reader = stream.getReader();
    this.signal = signal;
    this.onProgress = onProgress;
    this.maxBytes = maxBytes;
    this.hash = new Sha1Stream();
    this.chunk = new Uint8Array();
    this.offset = 0;
    this.bytes = 0;
    this.done = false;
  }

  async pull() {
    checkAbort(this.signal);
    if (this.done) return false;
    const result = await this.reader.read();
    if (result.done) { this.done = true; return false; }
    this.chunk = result.value instanceof Uint8Array ? result.value : new Uint8Array(result.value);
    if (this.bytes + this.chunk.byteLength > this.maxBytes) throw new Error('资源分包超过索引声明大小');
    this.offset = 0;
    this.bytes += this.chunk.byteLength;
    this.hash.update(this.chunk);
    this.onProgress?.(this.bytes);
    return true;
  }

  async readExact(size) {
    if (!Number.isSafeInteger(size) || size < 0) throw new Error('资源包 ZIP 长度无效');
    const output = new Uint8Array(size);
    let written = 0;
    while (written < size) {
      if (this.offset >= this.chunk.byteLength && !(await this.pull())) throw new Error('资源包 ZIP 不完整');
      const count = Math.min(size - written, this.chunk.byteLength - this.offset);
      output.set(this.chunk.subarray(this.offset, this.offset + count), written);
      written += count;
      this.offset += count;
    }
    return output;
  }

  async skipExact(size) {
    if (!Number.isSafeInteger(size) || size < 0) throw new Error('资源包 ZIP 长度无效');
    let skipped = 0;
    while (skipped < size) {
      if (this.offset >= this.chunk.byteLength && !(await this.pull())) throw new Error('资源包 ZIP 不完整');
      const count = Math.min(size - skipped, this.chunk.byteLength - this.offset);
      skipped += count;
      this.offset += count;
    }
  }

  async drain() {
    this.offset = this.chunk.byteLength;
    while (await this.pull()) this.offset = this.chunk.byteLength;
  }

  async close() {
    if (!this.done) await this.reader.cancel().catch(() => {});
    this.reader.releaseLock();
  }
}

/** Stream the server-built stored ZIP: unpack entries as network chunks arrive, then authenticate the whole ZIP once. */
export async function readTransportPack(response, pack, { signal, onProgress, selectedPaths = null } = {}) {
  if (!response?.body?.getReader || !pack || !Number.isSafeInteger(pack.size) || pack.size <= 0
    || pack.size > RESOURCE_PACK_MAX_BYTES || !Array.isArray(pack.files)
    || !/^[0-9a-f]{40}$/.test(pack.sha1 || '')) throw new Error('资源分包缺少可校验的整包指纹或流');
  let lastProgressAt = -Infinity;
  const source = new PackStreamReader(response.body, { signal, maxBytes: pack.size, onProgress: (loaded) => {
    const now = performance.now();
    if (loaded < pack.size && now - lastProgressAt < 250) return;
    lastProgressAt = now;
    onProgress?.(loaded);
  } });
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const entries = [];
  try {
    const local = async (expectedName, maxBytes, { skip = false } = {}) => {
      const header = await source.readExact(30);
      const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
      if (view.getUint32(0, true) !== 0x04034b50) throw new Error('资源分包 ZIP 本地文件头无效');
      const flags = view.getUint16(6, true);
      const method = view.getUint16(8, true);
      const compressed = view.getUint32(18, true);
      const uncompressed = view.getUint32(22, true);
      const nameLength = view.getUint16(26, true);
      const extraLength = view.getUint16(28, true);
      if (flags !== 0 || method !== 0 || compressed !== uncompressed || extraLength !== 0
        || !nameLength || nameLength > 4096 || uncompressed > maxBytes) {
        throw new Error('资源分包 ZIP 格式或大小无效');
      }
      const name = decoder.decode(await source.readExact(nameLength));
      if (name !== expectedName) throw new Error(`资源分包 ZIP 条目顺序无效：${name}`);
      if (skip) { await source.skipExact(uncompressed); return null; }
      return source.readExact(uncompressed);
    };

    let unpackedBytes = 0;
    for (let i = 0; i < pack.files.length; i++) {
      const row = pack.files[i];
      if (!row || !Number.isSafeInteger(row.size) || row.size < 0 || row.size > MAX_FILE_BYTES
        || !CONTENT_HASH_RE.test(row.hash || '')) throw new Error('资源分包文件索引无效');
      unpackedBytes += row.size;
      if (unpackedBytes > pack.size) throw new Error('资源分包解压大小超限');
      // Unselected category members still participate in the package digest,
      // but do not need a second in-memory copy while this pack is unpacked.
      const selected = !selectedPaths || selectedPaths.has(resourcePath(row.url));
      if (selected) {
        const bytes = await local(`resources/${i}`, MAX_FILE_BYTES);
        if (bytes.byteLength !== row.size) throw new Error(`资源分包文件大小不符：${row.url}`);
        entries.push({ row, bytes });
      } else {
        await local(`resources/${i}`, MAX_FILE_BYTES, { skip: true });
      }
    }

    const manifestBytes = await local(ARCHIVE_MANIFEST,
      Math.min(MAX_MANIFEST_BYTES, Math.max(0, pack.size - unpackedBytes)));
    if (unpackedBytes + manifestBytes.byteLength > pack.size) throw new Error('资源分包解压大小超限');
    let doc;
    try { doc = JSON.parse(decoder.decode(manifestBytes)); } catch { throw new Error('资源分包内清单无效'); }
    if (doc?.format !== 'stronghold-resource-zip' || doc.version !== 2
      || !Array.isArray(doc.files) || doc.files.length !== pack.files.length) {
      throw new Error('资源分包内清单格式无效');
    }
    for (let i = 0; i < pack.files.length; i++) {
      const expected = pack.files[i];
      const row = doc.files[i];
      if (!row || row.path !== `resources/${i}` || resourcePath(row.url) !== resourcePath(expected.url)
        || row.hash !== expected.hash || row.size !== expected.size) {
        throw new Error(`资源分包内清单与索引不符：${expected.url}`);
      }
    }
    // The central directory and end record are authenticated by the package digest;
    // no individual entry digest/CRC pass is needed for these server-indexed packs.
    await source.drain();
    if (source.bytes !== pack.size || source.hash.digest() !== pack.sha1) throw new Error('资源分包整包校验失败');
    return entries;
  } finally {
    await source.close();
  }
}

