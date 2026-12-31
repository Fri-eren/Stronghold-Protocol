#!/usr/bin/env node
// 按"槽位 -> 文件名"的映射安装大厅皮肤（配合 lobby-ui-tool 使用）
//   node tools/ui-skin/apply-map.mjs [map.json]
import { readdirSync, statSync, copyFileSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join, extname, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const INBOX = 'D:\\卫戍协议测试\\lobby-ui';
const MAP = process.argv[2] || 'D:\\卫戍协议测试\\lobby-ui-tool\\lobby-map.json';
const OUT_DIR = join(ROOT, 'public', 'assets', 'ui', 'lobby');
const OUT_CSS = join(ROOT, 'public', 'css', 'ui-skin.css');
const SLOTS = JSON.parse(readFileSync(join(HERE, 'slots.json'), 'utf8'));

function walk(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, acc);
    else acc.push(p);
  }
  return acc;
}
if (!existsSync(MAP)) { console.error('找不到映射文件: ' + MAP); process.exit(1); }
const map = JSON.parse(readFileSync(MAP, 'utf8'));
const pool = walk(INBOX);
mkdirSync(OUT_DIR, { recursive: true });
const rules = [];
let n = 0;
const missing = [];
for (const [slot, fileName] of Object.entries(map)) {
  const s = SLOTS[slot];
  if (!s) { missing.push(slot + ' (未知槽位)'); continue; }
  const hit = pool.find((p) => basename(p) === fileName);
  if (!hit) { missing.push(slot + ' <- ' + fileName + ' (找不到文件)'); continue; }
  const ext = extname(hit).toLowerCase();
  copyFileSync(hit, join(OUT_DIR, slot + ext));
  const url = '/assets/ui/lobby/' + slot + ext;
  if (s.prop === 'background-image') {
    const fit = s.fit || 'cover';
    rules.push(s.sel + '{background-image:url("' + url + '")!important;background-size:' + fit + '!important;background-repeat:no-repeat!important;background-position:center!important;}');
  } else {
    rules.push(s.sel + '{' + s.prop + ':url("' + url + '")!important;}');
  }
  n++;
}
writeFileSync(OUT_CSS, '/* ui-skin.css — 由 tools/ui-skin/apply-map.mjs 生成，勿手改 */\n' + rules.join('\n') + '\n', 'utf8');
console.log('已应用 ' + n + ' 个槽位');
if (missing.length) { console.log('跳过：'); for (const m of missing) console.log('  ' + m); }