#!/usr/bin/env node
// 大厅 UI 皮肤安装器
//   node tools/ui-skin/install.mjs           安装 / 更新（把 lobby-ui/ 里的图装进程序）
//   node tools/ui-skin/install.mjs --clean   清空皮肤，恢复默认外观
//   node tools/ui-skin/install.mjs --list    列出可用槽位
//
// 图片放在 D:\卫戍协议测试\lobby-ui\（可建子目录分类），文件名（不含扩展名）= 槽位名。
import { readdirSync, statSync, copyFileSync, mkdirSync, writeFileSync, existsSync, rmSync, readFileSync } from 'node:fs';
import { join, extname, basename, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const INBOX = 'D:\\卫戍协议测试\\lobby-ui';
const OUT_DIR = join(ROOT, 'public', 'assets', 'ui', 'lobby');
const OUT_CSS = join(ROOT, 'public', 'css', 'ui-skin.css');
const SLOTS = JSON.parse(readFileSync(join(HERE, 'slots.json'), 'utf8'));
const EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);

const argv = process.argv.slice(2);
if (argv.includes('--list')) {
  console.log('可用槽位（文件名 = 槽位名）：');
  for (const [k, v] of Object.entries(SLOTS)) console.log('  ' + k.padEnd(18) + v.sel + '  ' + v.prop);
  process.exit(0);
}
if (argv.includes('--clean')) {
  if (existsSync(OUT_DIR)) rmSync(OUT_DIR, { recursive: true, force: true });
  writeFileSync(OUT_CSS, '/* ui-skin.css — 未安装大厅皮肤（install.mjs 生成） */\n', 'utf8');
  console.log('已清空大厅皮肤');
  process.exit(0);
}

function walk(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, acc);
    else if (EXTS.has(extname(name).toLowerCase())) acc.push(p);
  }
  return acc;
}

const files = walk(INBOX);
if (!files.length) {
  console.log('lobby-ui 里没有图片：' + INBOX);
  process.exit(0);
}
mkdirSync(OUT_DIR, { recursive: true });
const rules = [];
const used = new Set();
const unknown = [];
for (const f of files) {
  const slot = basename(f, extname(f));
  if (!SLOTS[slot]) { unknown.push(relative(INBOX, f)); continue; }
  const ext = extname(f).toLowerCase();
  const out = join(OUT_DIR, slot + ext);
  copyFileSync(f, out);
  const url = '/assets/ui/lobby/' + slot + ext;
  const s = SLOTS[slot];
  const bg = s.prop === 'background-image' ? `background-image:url("${url}")!important;background-size:${s.fit || 'cover'}!important;background-repeat:no-repeat!important;background-position:center!important;` : `${s.prop}:url("${url}")!important;`;
  rules.push(`${s.sel}{${bg}}`);
  used.add(slot);
}
const css = '/* ui-skin.css — 由 tools/ui-skin/install.mjs 生成，勿手改 */\n' + rules.join('\n') + '\n';
writeFileSync(OUT_CSS, css, 'utf8');
console.log('已安装 ' + used.size + ' 个槽位 -> ' + OUT_CSS);
if (unknown.length) {
  console.log('忽略 ' + unknown.length + ' 个不认识的文件（名字不是槽位名）：');
  for (const u of unknown.slice(0, 20)) console.log('  ' + u);
}
