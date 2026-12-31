#!/usr/bin/env node
// tools/set-level.mjs — set an account's 等级 / 经验. The level is the account's OWN lifetime experience
// (server/accountData.js progress.exp): it does not depend on the match records, so 清空战绩, the 20-record cap and a
// device switch never change it. LV = min(60, 1 + floor(exp / 300)) — the settle screen's formula
// (public/js/screens/settle.js: LV_EXP 300, LV_MAX 60).
//
// Usage:
//   node tools/set-level.mjs --account "名字#1234" --level 60
//   node tools/set-level.mjs --account 123456789 --exp 17700
//   node tools/set-level.mjs --account "名字#1234" --level 30 --dry-run
//   node tools/set-level.mjs --list --query 名字
//   node tools/set-level.mjs --help
//
// Options:
//   --account <qq | 名字#1234 | accountId>   who to set
//   --level <1..60>                          the level to set (exp = (level - 1) * 300)
//   --exp <n>                                the experience to set instead (0..1000000000)
//   --list [--query <text>]                  print the accounts the admin API knows, with their LV
//   --token <t> / --token-file <f>           the SP_ACCOUNT_ADMIN_TOKEN (else the env, else a default path)
//   --port <n>                               the account-admin loopback port (default: SP_ACCOUNT_ADMIN_PORT or 3002)
//   --file <account-data.json>               the account-data file (default: found under .state/)
//   --state <dir>                            the state directory that holds account-data.json
//   --game-port <n>                          the game port whose state directory is used (default: the newest one)
//   --force                                  edit the file even when a server answers on its port (it WILL overwrite it)
//   --dry-run                                print what would change, change nothing
//
// Two ways, in this order:
//   1. The account-admin loopback API (the server keeps running): GET /api/accounts?query=… then
//      POST /api/accounts/<id>/progress. Needs the token.
//   2. Use the account-data store offline when the API is not reachable, after backing up its snapshot and batches.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAccountDataStore } from '../server/accountData.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LV_EXP = 300;
const LV_MAX = 60;
const levelOf = (exp) => Math.min(LV_MAX, 1 + Math.floor(Math.max(0, Number(exp) || 0) / LV_EXP));

function parseArgs(argv) {
  const o = { port: Number(process.env.SP_ACCOUNT_ADMIN_PORT) || 3002, dryRun: false, force: false, list: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const key = a.split('=')[0];
    const val = () => (a.indexOf('=') >= 0 ? a.slice(a.indexOf('=') + 1) : argv[++i]);
    if (key === '--account') o.account = val();
    else if (key === '--level') o.level = Number(val());
    else if (key === '--exp') o.exp = Number(val());
    else if (key === '--token') o.token = val();
    else if (key === '--token-file') o.tokenFile = val();
    else if (key === '--port') o.port = Number(val()) || o.port;
    else if (key === '--file') o.file = val();
    else if (key === '--state') o.state = val();
    else if (key === '--game-port') o.gamePort = Number(val());
    else if (key === '--query') { o.query = val(); o.list = true; }
    else if (key === '--list') o.list = true;
    else if (key === '--force') o.force = true;
    else if (key === '--dry-run') o.dryRun = true;
    else if (key === '--help' || key === '-h') o.help = true;
    else throw new Error('未知参数 ' + a);
  }
  return o;
}

/** The token: --token, the env, --token-file, then the panel's usual places beside the app directory. */
async function resolveToken(o) {
  if (o.token) return o.token;
  if (process.env.SP_ACCOUNT_ADMIN_TOKEN) return process.env.SP_ACCOUNT_ADMIN_TOKEN.trim();
  const candidates = [o.tokenFile, path.join(ROOT, 'sp-private', 'admin-token'), path.join(ROOT, '..', 'sp-private', 'admin-token')].filter(Boolean);
  for (const file of candidates) {
    try { const text = (await fs.readFile(file, 'utf8')).trim(); if (text) return text; } catch { /* the next one */ }
  }
  return null;
}

const accountLabel = (a) => a.name + '#' + a.tag + '（QQ ' + a.qq + '，id ' + a.id + '）';

/** GET the accounts the admin API knows (null when there is no admin listener). */
async function apiList(o) {
  const token = await resolveToken(o);
  if (!token) return null;
  const query = o.account || o.query || '';
  const url = 'http://127.0.0.1:' + o.port + '/api/accounts?limit=200' + (query ? '&query=' + encodeURIComponent(query) : '');
  let res;
  try {
    res = await fetch(url, { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(4000) });
  } catch { return null; }
  if (res.status === 401) throw new Error('管理令牌不对（--token / SP_ACCOUNT_ADMIN_TOKEN）');
  if (!res.ok) throw new Error('管理接口返回 HTTP ' + res.status);
  const body = await res.json();
  return { token, accounts: Array.isArray(body.accounts) ? body.accounts : [] };
}

/** Find the one account 'account' names (QQ, 名字#编号, or the id). */
function pick(list, account) {
  const want = String(account).trim();
  const rows = list.map((a) => ({ id: a.id, name: a.name, tag: a.tag, qq: a.qq, progress: a.progress, level: a.level }));
  const exact = rows.filter((a) => a.id === want || a.qq === want || a.name + '#' + a.tag === want);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) throw new Error('匹配到 ' + exact.length + ' 个账号，请用 id 指定：\n' + exact.map((a) => '  ' + accountLabel(a)).join('\n'));
  const loose = rows.filter((a) => String(a.name).indexOf(want) >= 0 || String(a.qq).indexOf(want) >= 0);
  if (loose.length === 1) return loose[0];
  if (!loose.length) throw new Error('没有找到账号 ' + want + '（先用 --list --query 搜一下）');
  throw new Error(want + ' 匹配到多个账号，请指定得更具体：\n' + loose.map((a) => '  ' + accountLabel(a)).join('\n'));
}

/** POST the new experience through the admin API. */
async function setViaApi(o, token, account, exp) {
  const url = 'http://127.0.0.1:' + o.port + '/api/accounts/' + encodeURIComponent(account.id) + '/progress';
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ exp }),
    signal: AbortSignal.timeout(4000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('设置失败：HTTP ' + res.status + ' ' + (body.error || ''));
  return body;
}

async function dataMtime(file) {
  const times = await Promise.all([file, `${file}.changes`].map((name) => fs.stat(name)
    .then((stat) => stat.mtimeMs, (err) => { if (err.code !== 'ENOENT') throw err; return 0; })));
  return Math.max(...times);
}

/** The newest account-data store under .state/ (one state directory per game port). */
async function findDataFile(o) {
  if (o.file) return path.resolve(o.file);
  if (process.env.SP_ACCOUNT_DATA_FILE) return path.resolve(process.env.SP_ACCOUNT_DATA_FILE);
  const stateRoot = path.join(ROOT, '.state');
  if (o.state) {
    const dir = path.resolve(o.state);
    const direct = path.join(dir, 'account-data.json');
    if (await dataMtime(direct)) return direct;
  }
  let names;
  try { names = await fs.readdir(stateRoot); } catch (err) { throw new Error('找不到 .state/：用 --file 指定 account-data.json', { cause: err }); }
  const dirs = names.filter((n) => (o.gamePort ? n === 'server-' + o.gamePort : n.indexOf('server-') === 0));
  const found = [];
  for (const name of dirs) {
    const file = path.join(stateRoot, name, 'account-data.json');
    const mtime = await dataMtime(file);
    if (mtime) found.push({ file, mtime });
  }
  found.sort((a, b) => b.mtime - a.mtime);
  if (found.length) return found[0].file;
  if (dirs.length) return path.join(stateRoot, dirs[0], 'account-data.json');
  if (o.state) return path.join(path.resolve(o.state), 'account-data.json');
  throw new Error('没有找到 account-data.json：用 --file 或 --state 指定');
}

/** A server answering on the state directory's port would overwrite a file edit: refuse unless --force. */
async function refuseIfRunning(file, o) {
  const m = /server-(\d+)$/.exec(path.dirname(file));
  const port = Number(m && m[1]);
  if (!port) return;
  try { await fetch('http://127.0.0.1:' + port + '/healthz', { signal: AbortSignal.timeout(1500) }); }
  catch { return; }
  if (o.force) { console.log('⚠ 服务器正在运行（端口 ' + port + '）：--force 下继续，它随时会把内存里的副本写回。'); return; }
  throw new Error('服务器正在这个状态目录对应的端口（' + port + '）上运行：先停服再改，或改用管理接口（设好 SP_ACCOUNT_ADMIN_TOKEN）。确实要直接改文件就加 --force。');
}

/** Update experience using the same storage format and migrations as the server. */
async function setViaFile(o, exp) {
  const file = await findDataFile(o);
  await refuseIfRunning(file, o);
  const accountsFile = path.join(path.dirname(file), 'accounts.json');
  let accountsDoc = null;
  try { accountsDoc = JSON.parse(await fs.readFile(accountsFile, 'utf8')); } catch { /* --id still works */ }
  const data = createAccountDataStore({ file, writeDelayMs: 0 });
  await data.load({ migrate: false });
  const fromAccounts = Array.isArray(accountsDoc && accountsDoc.accounts) ? accountsDoc.accounts : [];
  const fromData = data.accountIds().map((id) => ({ id }));
  const pool = fromAccounts.length ? fromAccounts : fromData;
  const wanted = String(o.account);
  const byId = fromData.find((a) => a.id === wanted) || fromAccounts.find((a) => a.id === wanted);
  const account = byId ? { id: byId.id, name: byId.name || byId.id, tag: byId.tag || '????', qq: byId.qq || '' } : pick(pool, wanted);
  const before = data.progressOf(account.id).exp;
  if (o.dryRun) return { file, account, before, after: exp, dryRun: true };
  const backup = file + '.bak-' + new Date().toISOString().replace(/[:.]/g, '-');
  try { await fs.copyFile(file, backup); } catch (err) { if (!err || err.code !== 'ENOENT') throw err; }
  try { await fs.cp(`${file}.changes`, `${backup}.changes`, { recursive: true }); }
  catch (err) { if (err.code !== 'ENOENT') throw err; }
  await data.load();
  await data.setProgress(account.id, exp);
  return { file, account, before, after: exp, backup };
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.help) {
    const src = (await fs.readFile(fileURLToPath(import.meta.url), 'utf8')).split('\n');
    const end = src.findIndex((l, i) => i > 0 && l.indexOf('//') !== 0);
    console.log(src.slice(1, end).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
    return 0;
  }
  const exp = o.exp != null && Number.isFinite(o.exp) ? Math.max(0, Math.floor(o.exp))
    : o.level != null && Number.isFinite(o.level) ? Math.max(0, Math.round((o.level - 1) * LV_EXP)) : null;
  if (o.level != null && (!Number.isFinite(o.level) || o.level < 1 || o.level > LV_MAX)) throw new Error('--level 取 1..' + LV_MAX);

  let api = null;
  try { api = await apiList(o); }
  catch (err) { if (o.list) throw err; } // an unusable token only matters when the API is the plan

  if (o.list || !o.account) {
    if (!api) throw new Error('--list 需要管理接口（服务器在跑，且令牌正确）');
    for (const a of api.accounts.slice(0, 200)) {
      const e = Number(a.progress && a.progress.exp);
      console.log(a.name + '#' + a.tag + '  QQ ' + a.qq + '  id ' + a.id + '  LV ' + (Number.isFinite(a.level) ? a.level : levelOf(e)) + '  exp ' + (Number.isFinite(e) ? e : '?'));
    }
    if (!api.accounts.length) console.log('（没有匹配的账号）');
    return 0;
  }
  if (exp == null) throw new Error('要么 --level <1..' + LV_MAX + '>，要么 --exp <n>');

  let out;
  if (api) {
    const account = pick(api.accounts, o.account);
    if (o.dryRun) { console.log('[dry-run] ' + accountLabel(account) + '：经验 → ' + exp + '（LV ' + levelOf(exp) + '）'); return 0; }
    const res = await setViaApi(o, api.token, account, exp);
    out = { account, before: Number(account.progress && account.progress.exp) || 0, after: Number(res.progress && res.progress.exp) || exp, via: '管理接口 :' + o.port };
  } else {
    const res = await setViaFile(o, exp);
    out = { account: res.account, before: res.before, after: res.after, via: '文件 ' + res.file, backup: res.backup, dryRun: res.dryRun };
  }
  console.log((out.dryRun ? '[dry-run] ' : '✓ ') + accountLabel(out.account));
  console.log('  经验 ' + out.before + ' → ' + out.after + '    LV ' + levelOf(out.before) + ' → LV ' + levelOf(out.after));
  console.log('  方式：' + out.via + (out.backup ? '（备份 ' + out.backup + '）' : ''));
  console.log(out.via.indexOf('文件') === 0
    ? '  改完重启服务器；玩家重新登录或刷新页面后生效。'
    : '  玩家刷新页面 / 重新登录后生效。');
  return 0;
}

main().then((code) => process.exit(code || 0), (err) => { console.error('✗ ' + ((err && err.message) || err)); process.exit(1); });
