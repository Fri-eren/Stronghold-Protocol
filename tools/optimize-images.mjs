// tools/optimize-images.mjs — run the WebP pass with whatever encoder this machine has.
//
//   1. Python + Pillow (tools/optimize-images.py): the primary converter, the same dependency the local extraction uses.
//      The interpreters are tried in the setup's order: the project's .venv-extract first, then py -3 / python / python3.
//   2. No usable Python? The local Chrome/Edge encodes the copies instead (tools/optimize-images-browser.mjs, a
//      throw-away loopback server + OffscreenCanvas). Same flags, same <file>.png.webp output.
//
//   npm run optimize:images                    # public/assets/char/avatar + char/portrait
//   npm run optimize:images -- --check         # report the savings, write nothing
//   npm run optimize:images -- --all --jobs 8
//   npm run optimize:images -- --prune --verbose
//
// Both encoders write <file>.png.webp next to the PNG; server/http/files.js webpSibling serves it to a client that
// accepts image/webp (same URL, Vary: Accept). With neither Pillow nor a browser, install Python 3 + Pillow
// (node tools/setup.mjs) or set CHROME_PATH.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrowser, optimizeWithBrowser } from './optimize-images-browser.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IS_WIN = process.platform === 'win32';
const VENV = path.join(ROOT, '.venv-extract', ...(IS_WIN ? ['Scripts', 'python.exe'] : ['bin', 'python']));
const SCRIPT = path.join(ROOT, 'tools', 'optimize-images.py');
const args = process.argv.slice(2);

/** The interpreters to try, in the setup's order (the project venv first: it already has Pillow). */
function candidates() {
  const list = [];
  if (existsSync(VENV)) list.push([VENV, []]);
  if (IS_WIN) list.push(['py', ['-3']]);
  list.push(['python', []], ['python3', []]);
  return list;
}

/** 1 = Pillow with WebP, 0 = Pillow without it, null = not a usable Python. */
function pillowState(command, prefix) {
  const probe = spawnSync(command, [...prefix, '-c', 'from PIL import features; print(1 if features.check("webp") else 0)'],
    { encoding: 'utf8', timeout: 20000, windowsHide: true });
  if (probe.error || probe.status !== 0) return null;
  return String(probe.stdout || '').trim().endsWith('1') ? 1 : 0;
}

for (const [command, prefix] of candidates()) {
  if (pillowState(command, prefix) !== 1) continue;
  const run = spawnSync(command, [...prefix, SCRIPT, ...args], { stdio: 'inherit', cwd: ROOT, windowsHide: true });
  process.exit(typeof run.status === 'number' ? run.status : 1);
}

// No Pillow: use the browser's encoder (the CLI flags mean the same thing).
const flag = (name, fallback = null) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] ?? fallback : fallback; };
const has = (name) => args.includes(name);
if (!findBrowser()) {
  console.error('No Python with Pillow + WebP support and no Chrome/Edge found.');
  console.error('  node tools/setup.mjs            # installs the extraction dependencies (Python + Pillow) into .venv-extract');
  console.error('  CHROME_PATH=<browser.exe> npm run optimize:images   # or point it at an existing Chrome/Edge');
  process.exit(1);
}
console.log('Pillow not found: encoding the copies in the local browser (pass CHROME_PATH to choose it).');
process.exit(await optimizeWithBrowser({
  root: flag('--root') ? path.resolve(ROOT, flag('--root')) : path.join(ROOT, 'public', 'assets'),
  only: has('--all') ? [''] : has('--only') ? String(flag('--only')).split(',').map((s) => s.trim()).filter(Boolean) : undefined,
  quality: Number(flag('--quality', 82)),
  check: has('--check'),
  force: has('--force'),
  prune: has('--prune'),
  verbose: has('--verbose'),
  batchSize: Number(flag('--batch', 16)),
}));
