import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, writeFile, stat, utimes, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createStaticHandler } from '../../server/http/static.js';
import { serveFile, acceptsWebp, CompressCache, staticCacheLimitBytes } from '../../server/http/files.js';
import { collectHashes } from '../../tools/asset-hashes.mjs';
import { ResourceStore } from '../../public/js/resources/store.js';
import { exportResourceZip, importResourceZip } from '../../public/js/resources/archive.js';
import { createResourceIndex } from '../../server/resources.js';

test('the compression cache budget is 96 MiB by default and SP_STATIC_CACHE_MB overrides it', () => {
  // The budget is the HTTP layer's largest allocation; a memory-constrained host lowers it instead of swapping.
  assert.equal(staticCacheLimitBytes({}), 96 << 20);
  assert.equal(staticCacheLimitBytes({ SP_STATIC_CACHE_MB: '16' }), 16 << 20);
  assert.equal(staticCacheLimitBytes({ SP_STATIC_CACHE_MB: '0' }), 96 << 20, 'unset / invalid keeps the default');
  assert.equal(staticCacheLimitBytes({ SP_STATIC_CACHE_MB: 'lots' }), 96 << 20);
  assert.equal(staticCacheLimitBytes({ SP_STATIC_CACHE_MB: '2000' }), 1024 << 20, 'capped at 1 GiB');
  assert.equal(new CompressCache(1024).maxTotal, 1024, 'an explicit budget is still honoured');
});

async function fixture(t, { size = 20000 } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'sp-precompressed-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const publicDir = path.join(root, 'public');
  await mkdir(path.join(publicDir, 'assets'), { recursive: true });
  await mkdir(path.join(root, 'data'));
  const raw = Buffer.alloc(size, 'skeleton raw bytes! ');
  const file = path.join(publicDir, 'assets', 'a.skel');
  const side = file + '.br', gz = file + '.gz';
  await writeFile(file, raw);
  const br = zlib.brotliCompressSync(raw);
  const gzip = zlib.gzipSync(raw);
  await writeFile(side, br); await writeFile(gz, gzip);
  const now = new Date();
  await utimes(file, now, now); await utimes(side, now, now); await utimes(gz, now, now);
  return { root, publicDir, file, side, gz, raw, br, gzip };
}

async function listen(t, handler) {
  const server = http.createServer((req, res) => {
    void handler(req, res).catch((error) => { res.writeHead(500); res.end(error.message); });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return server.address().port;
}

function request(port, headers = {}, method = 'GET', url = '/assets/a.skel') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: url, headers, method }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    req.on('error', reject); req.end();
  });
}

test('static Brotli/gzip preserve negotiation, ETags, MIME, HEAD, identity and raw Range', async (t) => {
  const f = await fixture(t);
  const cache = { get: () => { throw new Error('Static sibling must avoid compression cache'); } };
  const port = await listen(t, async (req, res) => serveFile(req, res, f.file, await stat(f.file),
    'public', ['assets', 'a.skel'], '', cache, {}));
  const br = await request(port, { 'Accept-Encoding': 'br, gzip' });
  assert.equal(br.status, 200);
  assert.deepEqual(br.body, f.br);
  assert.equal(br.headers['content-encoding'], 'br');
  assert.equal(Number(br.headers['content-length']), f.br.length);
  assert.equal(br.headers.vary, 'Accept-Encoding');
  assert.equal(br.headers['content-type'], 'application/octet-stream');
  assert.equal(br.headers['cache-control'], 'public, max-age=86400');
  assert.match(br.headers.etag, /-br-static-/);
  const gzip = await request(port, { 'Accept-Encoding': 'gzip, br;q=0' });
  assert.deepEqual(gzip.body, f.gzip);
  assert.equal(gzip.headers['content-encoding'], 'gzip');
  assert.notEqual(gzip.headers.etag, br.headers.etag);
  const head = await request(port, { 'Accept-Encoding': 'br' }, 'HEAD');
  assert.equal(head.body.length, 0);
  assert.equal(head.headers['content-length'], br.headers['content-length']);
  const modified = await request(port, { 'Accept-Encoding': 'br', 'If-None-Match': br.headers.etag });
  assert.equal(modified.status, 304);
  const identity = await request(port, { 'Accept-Encoding': 'identity' });
  assert.deepEqual(identity.body, f.raw);
  assert.equal(identity.headers['content-encoding'], undefined);
  const range = await request(port, { 'Accept-Encoding': 'br', Range: 'bytes=2-7' });
  assert.equal(range.status, 206);
  assert.deepEqual(range.body, f.raw.subarray(2, 8));
  assert.equal(range.headers['content-encoding'], undefined);
  assert.equal(range.headers['content-range'], `bytes 2-7/${f.raw.length}`);
  assert.equal((await request(port, { Range: `bytes=${f.raw.length}-` })).status, 416);
});

test('stale or missing siblings fall back; new sibling revision invalidates ETag', async (t) => {
  const f = await fixture(t);
  const cache = new CompressCache();
  const port = await listen(t, async (req, res) => serveFile(req, res, f.file, await stat(f.file),
    'public', ['assets', 'a.skel'], '', cache, {}));
  const first = await request(port, { 'Accept-Encoding': 'br' });
  const future = new Date(Date.now() + 3000);
  await utimes(f.side, future, future);
  const changed = await request(port, { 'Accept-Encoding': 'br', 'If-None-Match': first.headers.etag });
  assert.equal(changed.status, 200);
  assert.notEqual(changed.headers.etag, first.headers.etag);
  const past = new Date(Date.now() - 20000);
  await utimes(f.side, past, past);
  const stale = await request(port, { 'Accept-Encoding': 'br' });
  assert.deepEqual(zlib.brotliDecompressSync(stale.body), f.raw);
  assert.doesNotMatch(stale.headers.etag, /static/);
  assert.equal(cache.map.size, 1);
  await rm(f.gz);
  const missing = await request(port, { 'Accept-Encoding': 'gzip' });
  assert.deepEqual(zlib.gunzipSync(missing.body), f.raw);
  assert.equal(cache.map.size, 2);
});


test('a WebP sibling is served to clients that accept image/webp: Vary: Accept, its own ETag, stale copies fall back', async (t) => {
  const f = await fixture(t);
  const png = path.join(f.publicDir, 'assets', 'a.png');
  const webp = png + '.webp';
  const raw = Buffer.alloc(30000, 7);
  const small = Buffer.alloc(9000, 9);
  await writeFile(png, raw);
  await writeFile(webp, small);
  const now = new Date();
  await utimes(png, now, now);
  await utimes(webp, now, now);
  const port = await listen(t, async (req, res) => serveFile(req, res, png, await stat(png),
    'public', ['assets', 'a.png'], '', new CompressCache(), {}, { cacheControl: 'public, max-age=31536000, immutable' }));
  assert.equal(acceptsWebp({ headers: { accept: 'image/avif,image/webp,image/png,*/*' } }), true);
  assert.equal(acceptsWebp({ headers: { accept: '*/*' } }), false, 'a wildcard accept promises nothing about decoding');
  assert.equal(acceptsWebp({ headers: {} }), false);

  const web = await request(port, { Accept: 'image/avif,image/webp,image/png,*/*' });
  assert.equal(web.status, 200);
  assert.deepEqual(web.body, small);
  assert.equal(web.headers['content-type'], 'image/webp');
  assert.equal(web.headers.vary, 'Accept');
  assert.equal(Number(web.headers['content-length']), small.length);
  assert.match(web.headers.etag, /-webp-/);
  assert.equal(web.headers['cache-control'], 'public, max-age=31536000, immutable');

  const plain = await request(port, { Accept: 'image/png' });
  assert.deepEqual(plain.body, raw);
  assert.equal(plain.headers['content-type'], 'image/png');
  assert.equal(plain.headers.vary, undefined);
  assert.notEqual(plain.headers.etag, web.headers.etag, 'each representation has its own validator');

  const head = await request(port, { Accept: 'image/webp' }, 'HEAD');
  assert.equal(head.body.length, 0);
  assert.equal(head.headers['content-length'], String(small.length));
  assert.equal((await request(port, { Accept: 'image/webp', 'If-None-Match': web.headers.etag })).status, 304);

  // a Range request is served from the PNG: byte ranges of the two representations are not interchangeable
  const ranged = await request(port, { Accept: 'image/webp', Range: 'bytes=2-7' });
  assert.equal(ranged.status, 206);
  assert.deepEqual(ranged.body, raw.subarray(2, 8));

  // a copy older than its PNG is stale (the art changed) and must not be served
  const past = new Date(Date.now() - 20000);
  await utimes(webp, past, past);
  const stale = await request(port, { Accept: 'image/webp' });
  assert.deepEqual(stale.body, raw);
  assert.equal(stale.headers['content-type'], 'image/png');

  // a copy no smaller than the PNG is not worth the negotiation
  const future = new Date(Date.now() + 2000);
  await writeFile(webp, Buffer.alloc(raw.length + 1, 1));
  await utimes(webp, future, future);
  assert.deepEqual((await request(port, { Accept: 'image/webp' })).body, raw);
});
test('the built client asset copies (/build/assets/) negotiate WebP too: the vite theme art lives there', async (t) => {
  // The vite build emits the UI theme art into public/build/assets/ui-share-20261112/ (vite.config.js uiThemeAssets), so in
  // build mode the theme images are served from /build/assets/... — their WebP copies must be negotiated there as well.
  const f = await fixture(t);
  const dir = path.join(f.publicDir, 'build', 'assets');
  await mkdir(dir, { recursive: true });
  const png = path.join(dir, 'a.png');
  const webp = png + '.webp';
  const raw = Buffer.alloc(30000, 7);
  const small = Buffer.alloc(9000, 9);
  await writeFile(png, raw);
  await writeFile(webp, small);
  const now = new Date();
  await utimes(png, now, now);
  await utimes(webp, now, now);
  const port = await listen(t, async (req, res) => serveFile(req, res, png, await stat(png),
    'public', ['build', 'assets', 'a.png'], '', new CompressCache(), {}));
  const web = await request(port, { Accept: 'image/avif,image/webp,image/png,*/*' }, 'GET', '/build/assets/a.png');
  assert.equal(web.status, 200);
  assert.deepEqual(web.body, small);
  assert.equal(web.headers['content-type'], 'image/webp');
  assert.equal(web.headers.vary, 'Accept');
  const plain = await request(port, { Accept: 'image/png' }, 'GET', '/build/assets/a.png');
  assert.deepEqual(plain.body, raw);
  assert.equal(plain.headers['content-type'], 'image/png');
});

test('large static sibling streams without dynamic cache and missing raw files remain 404', async (t) => {
  const f = await fixture(t, { size: 9 * 1024 * 1024 });
  const handler = createStaticHandler({ publicDir: f.publicDir, dataDir: path.join(f.root, 'data'),
    sharedDir: path.join(f.root, 'shared'), packsDir: path.join(f.root, 'packs'), clientBuild: false });
  const port = await listen(t, (req, res) => handler(req, res, req.url, ''));
  const response = await request(port, { 'Accept-Encoding': 'br' });
  assert.deepEqual(response.body, f.br);
  assert.equal(handler.cacheStats().gzipBytes, 0);
  await rm(f.file);
  assert.equal((await request(port, { 'Accept-Encoding': 'br' })).status, 404);
});

test('sidecar symlink outside the raw real directory is ignored', async (t) => {
  const f = await fixture(t);
  await rm(f.side);
  const outside = path.join(f.root, 'outside.br');
  await writeFile(outside, f.br);
  try { await symlink(outside, f.side); }
  catch (error) {
    if (['EPERM', 'EACCES'].includes(error.code)) return t.skip('Symlink privilege unavailable');
    throw error;
  }
  const port = await listen(t, async (req, res) => serveFile(req, res, f.file, await stat(f.file),
    'public', ['assets', 'a.skel'], '', new CompressCache(), {}));
  assert.doesNotMatch((await request(port, { 'Accept-Encoding': 'br' })).headers.etag, /static/);
});

class MemoryCache {
  entries = new Map();
  async put(key, response) { this.entries.set(typeof key === 'string' ? key : key.url, response.clone()); }
  async match(key) { return this.entries.get(typeof key === 'string' ? key : key.url)?.clone(); }
  async keys() { return [...this.entries.keys()].map((url) => new Request(url)); }
  async delete(key) { return this.entries.delete(typeof key === 'string' ? key : key.url); }
}
class MemoryCaches {
  entries = new Map();
  async open(name) { if (!this.entries.has(name)) this.entries.set(name, new MemoryCache()); return this.entries.get(name); }
  async keys() { return [...this.entries.keys()]; }
  async delete(name) { return this.entries.delete(name); }
}

test('compressed transfers still hash/cache/export decoded bytes; existing cache needs no migration', async (t) => {
  const f = await fixture(t);
  const hashes = await collectHashes({ root: f.root });
  assert.equal(hashes.count, 1, 'static sidecars are not resource ZIP entries');
  await writeFile(path.join(f.root, 'data', 'assets.json'), JSON.stringify({ hash: 'fixture', ui: { a: '/assets/a.skel' } }));
  await writeFile(path.join(f.root, 'data', 'asset-hashes.json'), JSON.stringify(hashes));
  const { manifest } = await createResourceIndex({ dataDir: path.join(f.root, 'data'), publicDir: f.publicDir }).get();
  assert.equal(manifest.files[0].size, f.raw.length);
  const cache = new CompressCache();
  const port = await listen(t, async (req, res) => serveFile(req, res, f.file, await stat(f.file),
    'public', ['assets', 'a.skel'], '', cache, {}));
  const origin = `http://127.0.0.1:${port}`;
  const caches = new MemoryCaches();
  let calls = 0;
  const fetcher = (url, options) => {
    calls++;
    return fetch(url, { ...options, headers: { 'Accept-Encoding': 'br' } });
  };
  const store = new ResourceStore(manifest, { caches, origin, fetcher });
  assert.equal((await store.download()).downloaded, 1);
  const response = await (await caches.open(store.cacheName)).match(origin + '/assets/a.skel');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), f.raw);
  assert.equal(response.headers.get('content-encoding'), null);
  assert.equal((await store.download()).downloaded, 0);
  assert.equal(calls, 1);
  const zip = await exportResourceZip(store);
  const destination = new ResourceStore(manifest, { caches: new MemoryCaches(), origin });
  assert.equal((await importResourceZip(destination, zip.blob)).imported, 1);
  assert.deepEqual(await readFile(f.file), f.raw);
});
