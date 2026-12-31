// tools/optimize-images-browser.mjs — the WebP pass without Pillow: encode in a local Chrome/Edge through a canvas.
//
// tools/optimize-images.py is the primary converter (Pillow, the local-extract dependency, faster and quality-tunable).
// When no Python with Pillow exists, tools/optimize-images.mjs calls this instead: the images are served from a
// throw-away loopback HTTP server, decoded and re-encoded by the browser's own WebP encoder (OffscreenCanvas
// convertToBlob), and the bytes come back to Node. Same flags, same files, same <file>.png.webp layout; the server
// (server/http/files.js webpSibling) does not care how the copy was made.
//
//   node tools/optimize-images-browser.mjs --check
//   node tools/optimize-images-browser.mjs --all --jobs 4
//   CHROME_PATH=/path/to/chrome node tools/optimize-images-browser.mjs
//
// The browser is found through EDGE_PATH / CHROME_PATH / PUPPETEER_EXECUTABLE_PATH, else the usual Edge and Chrome
// install locations. Nothing is uploaded: the page talks to 127.0.0.1 only.
/* global createImageBitmap, OffscreenCanvas -- the encoder runs inside the page. */
import { existsSync, promises as fsp, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Operator pictures plus the interface art (first screens, entry backdrops, official autochess sprites, icons).
const DEFAULT_DIRS = ['char/avatar', 'char/portrait', 'ui', 'ui-share-20261112', 'enemy', 'skill', 'item', 'band', 'token', 'prof', 'module', 'bond'];
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

/** The first browser that exists on this machine (env override first), or null. */
export function findBrowser(env = process.env) {
  const explicit = env.EDGE_PATH || env.CHROME_PATH || env.PUPPETEER_EXECUTABLE_PATH;
  if (explicit && existsSync(explicit)) return explicit;
  const win = [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  ];
  const mac = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  const linux = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
  for (const candidate of [...win, ...mac, ...linux]) if (existsSync(candidate)) return candidate;
  return null;
}

const human = (n) => (n / 1024 / 1024).toFixed(1) + ' MB';

/** PNG files below root/only ('' = every PNG under root). */
export async function pngFiles(root, only) {
  const out = [];
  const walk = async (dir) => {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(abs);
      else if (entry.name.toLowerCase().endsWith('.png')) out.push(abs);
    }
  };
  for (const rel of only) {
    const base = path.join(root, rel);
    try { if (!(await fsp.stat(base)).isDirectory()) continue; } catch { continue; }
    await walk(base);
  }
  return out.sort();
}

/** A fresh copy exists (newer than the PNG, non-empty)? */
function isFresh(dst, srcStat, force) {
  if (force || !existsSync(dst)) return false;
  try { const d = statSync(dst); return d.size > 0 && d.mtimeMs >= srcStat.mtimeMs; } catch { return false; }
}

/** Loopback server for the page: the art under public/, a blank /__optimize__ document, nothing else. */
async function servePublic(publicDir) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname === '/__optimize__') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><meta charset="utf-8"><title>optimize</title>');
        return;
      }
      const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const abs = path.resolve(publicDir, rel);
      if (!abs.startsWith(path.resolve(publicDir) + path.sep) || !MIME[path.extname(abs).toLowerCase()]) {
        res.writeHead(404); res.end(); return;
      }
      const bytes = await fsp.readFile(abs);
      res.writeHead(200, { 'Content-Type': MIME[path.extname(abs).toLowerCase()], 'Content-Length': bytes.length });
      res.end(req.method === 'HEAD' ? undefined : bytes);
    } catch {
      res.writeHead(404); res.end();
    }
  });
  server.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  return { server, port: server.address().port };
}

/** The in-page encoder: fetch → createImageBitmap → OffscreenCanvas → WebP blob → base64 (one batch of paths). */
async function convertBatch(page, paths, quality) {
  return page.evaluate(async (list, q) => {
    const out = [];
    for (const url of list) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) { out.push({ path: url, error: 'HTTP ' + res.status }); continue; }
        const blob = await res.blob();
        const bitmap = await createImageBitmap(blob);
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        canvas.getContext('2d').drawImage(bitmap, 0, 0);
        bitmap.close();
        const webp = await canvas.convertToBlob({ type: 'image/webp', quality: q });
        const bytes = new Uint8Array(await webp.arrayBuffer());
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        out.push({ path: url, before: blob.size, after: webp.size, data: btoa(bin) });
      } catch (err) {
        out.push({ path: url, error: String((err && err.message) || err) });
      }
    }
    return out;
  }, paths, quality);
}

/**
 * Encode the WebP copies with a local browser.
 * @param {{ root?: string, only?: string[], quality?: number, check?: boolean, force?: boolean, prune?: boolean,
 *   verbose?: boolean, browserPath?: string, batchSize?: number, log?: (line: string) => void }} opts
 * @returns {Promise<number>} exit code
 */
export async function optimizeWithBrowser(opts = {}) {
  const root = path.resolve(opts.root ?? path.join(ROOT, 'public', 'assets'));
  const only = opts.only ?? DEFAULT_DIRS;
  const quality = Math.max(0.1, Math.min(1, (opts.quality ?? 82) / 100));
  const log = opts.log ?? ((line) => console.log(line));
  const browserPath = opts.browserPath ?? findBrowser();
  if (!browserPath) {
    console.error('No Chrome or Edge found: set CHROME_PATH (or EDGE_PATH) to the browser executable.');
    return 1;
  }
  const puppeteer = (await import('puppeteer-core')).default;
  const files = await pngFiles(root, only);
  if (!files.length) {
    console.error('no PNG under ' + only.join(', '));
    return 1;
  }
  if (opts.prune) {
    const removed = await pruneCopies(files, log);
    if (removed) log('pruned ' + removed + ' orphaned cop' + (removed === 1 ? 'y' : 'ies'));
  }
  // fresh copies cost nothing: only the rest is sent to the browser
  const pending = [];
  for (const file of files) {
    const st = statSync(file);
    if (isFresh(file + '.webp', st, opts.force)) continue;
    pending.push({ file, url: '/' + path.relative(path.join(root, '..'), file).split(path.sep).join('/'), before: st.size });
  }
  const counts = { converted: 0, would: 0, fresh: files.length - pending.length, 'no-gain': 0, failed: 0 };
  // a fresh copy counts as itself: the summary compares what the page would download before / after the pass
  const pendingSet = new Set(pending.map((x) => x.file));
  let before = 0;
  let after = 0;
  for (const f of files) {
    before += statSync(f).size;
    if (pendingSet.has(f)) continue;
    // a fresh copy is what the page receives: count its WebP size, not the PNG's
    try { after += statSync(f + '.webp').size; } catch { after += statSync(f).size; }
  }
  let done = 0;
  if (pending.length) {
    const { server, port } = await servePublic(path.join(root, '..'));
    let browser = null;
    try {
      browser = await puppeteer.launch({
        executablePath: browserPath,
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars'],
      });
      const page = await browser.newPage();
      await page.goto('http://127.0.0.1:' + port + '/__optimize__');
      const batchSize = Math.max(1, Math.min(64, opts.batchSize ?? 16));
      for (let i = 0; i < pending.length; i += batchSize) {
        const batch = pending.slice(i, i + batchSize);
        const result = await convertBatch(page, batch.map((x) => x.url), quality);
        for (const item of result) {
          const entry = batch.find((x) => x.url === item.path);
          if (!entry) continue;
          done++;
          if (item.error) {
            counts.failed++;
            if (opts.verbose) log('failed    ' + path.relative(root, entry.file) + ': ' + item.error);
            after += entry.before;
            continue;
          }
          if (item.after >= entry.before) {
            counts['no-gain']++;
            after += entry.before;
            continue;
          }
          after += item.after;
          if (opts.check) {
            counts.would++;
            if (opts.verbose) log('would     ' + path.relative(root, entry.file) + '  ' + human(entry.before) + ' -> ' + human(item.after));
            continue;
          }
          const dst = entry.file + '.webp';
          const tmp = dst + '.tmp-' + process.pid;
          writeFileSync(tmp, Buffer.from(item.data, 'base64'));
          await fsp.rename(tmp, dst);
          counts.converted++;
          if (opts.verbose) log('converted ' + path.relative(root, entry.file) + '  ' + human(entry.before) + ' -> ' + human(item.after));
        }
        if (!opts.verbose) process.stdout.write('\r  ' + done + '/' + pending.length);
      }
      if (!opts.verbose) process.stdout.write('\n');
    } finally {
      try { await browser?.close(); } catch { /* already gone */ }
      server.close();
    }
  }
  const total = counts.converted + counts.would;
  log((opts.check ? 'would convert ' : 'converted ') + total + ' of ' + files.length + ' file(s); '
    + human(before) + ' -> ' + human(after) + ' (' + (before ? Math.round(100 * (1 - after / before)) : 0) + '% smaller); '
    + counts.fresh + ' fresh, ' + counts['no-gain'] + ' no gain, ' + counts.failed + ' failed');
  return counts.failed ? 1 : 0;
}

/** Remove .png.webp copies whose PNG is gone (the same --prune the Python pass does). */
async function pruneCopies(files, log) {
  const known = new Set(files.map((f) => f + '.webp'));
  let removed = 0;
  const walk = async (dir) => {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) { await walk(abs); continue; }
      if (!entry.name.endsWith('.png.webp') || known.has(abs)) continue;
      try { await fsp.rm(abs); removed++; if (log) log('pruned ' + abs); } catch { /* ignore */ }
    }
  };
  for (const rel of DEFAULT_DIRS) await walk(path.dirname(path.join(ROOT, 'public', 'assets', rel)));
  return removed;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const flag = (name, fallback = null) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] ?? fallback : fallback; };
  const has = (name) => args.includes(name);
  const only = has('--all') ? [''] : has('--only') ? String(flag('--only')).split(',').map((s) => s.trim()).filter(Boolean) : DEFAULT_DIRS;
  const code = await optimizeWithBrowser({
    root: flag('--root') ?? path.join(ROOT, 'public', 'assets'),
    only,
    quality: Number(flag('--quality', 82)),
    check: has('--check'),
    force: has('--force'),
    prune: has('--prune'),
    verbose: has('--verbose'),
    batchSize: Number(flag('--batch', 16)),
  });
  process.exit(code);
}
