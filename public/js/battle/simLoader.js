// Browser/Worker engine loader. Workers receive data and never fetch it (DESIGN §32.11).
import { resourceUrl, resourceCache, dataBasePath } from '../resourceUrl.js';
import { versionById } from '../../../shared/versions.js';

export const SIM_DATA_FILES = Object.freeze(['chess', 'enemies', 'tokens', 'stages', 'waves', 'bonds', 'items', 'garrisons', 'bands', 'effects', 'backups']);

function deepFreeze(root) {
  const stack = [root];
  while (stack.length) {
    const o = stack.pop();
    if (o === null || typeof o !== 'object' || Object.isFrozen(o)) continue;
    Object.freeze(o);
    for (const v of Object.values(o)) if (v !== null && typeof v === 'object') stack.push(v);
  }
  return root;
}

/**
 * Browser sim loader: the /sim/ modules + the data files (own frozen copies — the server's data is frozen too, so a
 * content bug that writes into a record fails identically on both sides). `raw` is that frozen data: the rehearsal
 * worker (battle/rehearsal.js) is handed the page's official copy once instead of fetching the files again. `data`
 * (DESIGN §32.6): the files of a room's content set the page checked (public/js/content.js) instead of fetching
 * /data/; `cs` names what was loaded; `bounds` its official-bounds snapshot (installSimBounds). `reuse(name)`: a file
 * of the original content the page already parsed (public/js/data.js `getRaw` — the match UI has ten of the eleven),
 * adopted instead of fetched and parsed again. `reuseOwner()` says what the page's store holds right now (data.js
 * `contentId`: null = the original): files are adopted only while it is null, so a content set that is already in the
 * store, or adopted while this load is in flight, is never handed to a simulation of the original content — the loader
 * fetches instead, exactly as before.
 */
let loadedScripts = false;
// 浏览器侧的 sim 模块一律走发布 tag（`/_v/<runtimeTag>/sim/…`，见 public/js/resourceUrl.js）：
// tag 是内容的摘要，内容一变 URL 就变，所以这些地址可以被浏览器直接存一年 —— 桩 nginx 上的
// `/sim/*.js` 原来每个都走 `no-cache` + 304 往返，一次页面加载十几个模块就是十几个来回
// （server/http/static.js 现在把「URL 上的 tag == 本次发布的 tag」直接当 immutable）。
// 自定义 base（测试的 file:/http: 基址、插件的临时目录）原样返回：那些字节不在发布的指纹里。
const simModule = (url) => (typeof url === 'string' && /^\/(?:sim|shared|data|packs)\//.test(url) ? resourceUrl(url) : url);
/**
 * Declarative operator traits (PLUGIN-DSL §10): a content set that ships them pins the app-owned runtime's bytes in every
 * participating garrison record (`operatorTrait.runtime`, server/plugins/operatorTraits.js' digest). The page checks the
 * runtime it is about to install against that digest, so a set cannot swap the trait interpreter. `fetchFn` is injectable
 * (tests). Returns the digest on a match, null when the data declares no trait runtime (no request at all), and rejects
 * when the bytes differ.
 */
export async function checkOperatorTraitRuntime(data, fetchFn = (...a) => globalThis.fetch(...a)) {
  const declared = Object.values(data?.garrisons ?? {}).map((g) => g?.operatorTrait?.runtime).find((h) => typeof h === 'string');
  if (!declared) return null;
  const res = await fetchFn(new URL('./operatorTraits.js', import.meta.url).href);
  if (!res || !res.ok) throw new Error('operator trait runtime unavailable');
  const bytes = await res.arrayBuffer();
  const view = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
  let digest = '';
  for (const b of view) digest += b.toString(16).padStart(2, '0');
  if (digest !== declared) throw new Error('PLUGIN_DSL_SHAPE operator trait runtime hash mismatch');
  return digest;
}
export async function loadBrowserSim({ base = '/sim/', dataBase = dataBasePath(), fetchFn = (...a) => globalThis.fetch(...a), data = null, cs = null, bounds = null,
  scripts = [], hashInput = null, nativeVerified = false, deferScripts = false, reuse = null,
  reuseOwner = null } = {}) {
  // The page's store holds the original content only while `reuseOwner()` returns null: a room's content set may
  // already be in it when a vanilla simulation starts, or be adopted while this load is in flight (content.js).
  // `original()` is checked around every retrieval, so either case falls back to fetching — the behaviour before reuse.
  const original = typeof reuse === 'function' && typeof reuseOwner === 'function' ? () => reuseOwner() === null : null;
  const [spec, simdata, support] = await Promise.all([
    import(simModule(`${base}spec.js`)), import(simModule(`${base}simdata.js`)), import(simModule(`${base}content/support/index.js`)),
  ]);
  const fetchOnce = async (n) => {
    try {
      const url = resourceUrl(`${dataBase}${n}.json`);
      const res = await fetchFn(url, { cache: resourceCache(url) });
      return res && res.ok ? await res.json() : null;
    } catch { return null; }
  };
  // (a content set's data: structured copies, frozen below like downloaded files)
  // `reuse(name)`: a file the page already parsed (public/js/data.js — the match UI loads ten of these eleven on entering
  // a room), adopted as it is instead of fetched and parsed a second time — one object graph per page instead of two
  // (about 8 MiB of heap and a 5 MB parse at the first battle). The adopted copies are the page's own objects; the
  // `deepFreeze` below is what keeps the sim's guarantee (a content bug that writes into a record fails here too).
  const files = data ? SIM_DATA_FILES.map((n) => (data[n] && typeof data[n] === 'object' ? structuredClone(data[n]) : null))
    : await Promise.all(SIM_DATA_FILES.map(async (n) => {
      // Checked before and after the retrieval: the store can change hands while the load is in flight, or during the
      // retrieval itself — an object from a content set is thrown away and the file fetched instead.
      let local = original && original() ? reuse(n) : null;
      if (local && original && !original()) local = null;
      if (local && typeof local === 'object') return local;
      return (await fetchOnce(n)) ?? fetchOnce(n);
    }));
  // a battle simulated without part of the data would still produce a plausible result the server accepts: never run
  // one — the loader fails (the next b.start retries it; meanwhile the server's deadline takes the field over)
  const missing = SIM_DATA_FILES.filter((n, i) => !files[i] || typeof files[i] !== 'object');
  if (missing.length) throw new Error(`simulation data unavailable: ${missing.join(', ')}`);
  const raw = {};
  SIM_DATA_FILES.forEach((n, i) => { raw[n] = deepFreeze(files[i]); });
  // 另一官方版本的数据集（versions M1，DESIGN §35.23）：把版本标记(config.version)和赛季(config.season)一起注入，
  // 内容模块才能像版本服（server/data.js getVersionData）那样按 charId / effectId 找到专属干员包与装备行为
  // （support isVersionData 读 config.version），并按赛季安装战斗内容 —— bonds/third.js install 的门槛
  // `config.season !== 'act3autochess'` 决定第三期 10 个盟约的战斗实现是否装上（乌萨斯击倒加临时层数的 kill 钩子、
  // battleEnd 转化、攻击力/生命值被动都在其中）；bonds/core.js 的旧谢拉格寒风/旧萨尔贡处理与 support.isFirstPeriod
  // 也读它。此前这里只注入 version：客户端打第三期时 season 恒为 undefined，于是临时层数会涨（特质/装备直接调
  // addTemporaryLayers，不走该门槛）、结束时却从不转化（用户报告：乌萨斯临时层数转固定层数完全没有发生），第一期
  // 房间也按第二期规则跑。官方 config.json 自带 season（data/versions/act3autochess-v3_1/config.json 的
  // "season": "act3autochess"），浏览器的版本集也下载它（public/js/content.js loadVersionSet 的 index.data 列出
  // config.json）；旧数据只有 version.id 时从官方版本表恢复赛季。data=null 不下载 config.json，raw 依旧不带 config。
  const cfg = data?.config;
  if (cfg && typeof cfg === 'object') {
    const marker = {};
    const season = typeof cfg.season === 'string' && cfg.season ? cfg.season : versionById(cfg.version?.id)?.season;
    if (season) marker.season = season;
    if (cfg.version && typeof cfg.version === 'object') marker.version = structuredClone(cfg.version);
    if (marker.season || marker.version) raw.config = deepFreeze(marker);
  }
  // 声明式干员特质 (PLUGIN-DSL §10): a content set that ships operator traits pins its runtime's bytes; the page checks
  // them and installs the layer before the first battle, exactly like the server host (server/plugins/operatorTraits.js).
  if (Object.values(raw.garrisons ?? {}).some((g) => g && g.operatorTrait)) {
    await checkOperatorTraitRuntime(raw, fetchFn);
    await (await import('./operatorTraits.js')).installOperatorTraits(raw, base);
  }
  simdata.setSimData(raw);
  if (typeof support.setGameData === 'function') support.setGameData(null); // re-read through the injected data
  await installSimBounds(base, raw, data ? bounds : undefined);
  if (!deferScripts && scripts.length) {
    // sdk/scriptLoad/extensions 同样走发布 tag：插件运行时也是「内容变、URL 变」才敢让浏览器长缓存。
    const sdkPath = /^file:/i.test(base) ? null : simModule('/shared/plugins/sdk.js');
    const sdkUrl = sdkPath ? new URL(sdkPath, globalThis.location.href).href
      : new URL('../../shared/plugins/sdk.js',base).href;
    const {loadScripts} = await import(new URL('scriptLoad.js',sdkUrl).href);
    await loadScripts(scripts,{hashInput,sdkUrl,extensionsUrl:simModule(base+'content/extensions.js'),cs,nativeVerified});
  } else if (loadedScripts) (await import(simModule(base+'content/extensions.js'))).resetExtensions();
  loadedScripts = !deferScripts && scripts.length > 0;
  return { spec, ds: new simdata.DataSource(raw, null), cs, raw };
}

/**
 * The official-bounds table of the engine's plugin caps (shared/plugins/officialBounds.js, DESIGN §32.5): the original
 * content's page scans the data it loaded (no request); a room's content set installs the snapshot its index lists
 * (public/js/content.js loads and checks it beside the data files) — the one the server validated against and its match
 * host installs too, so both simulate a modded battle with the same caps. A content set without one runs on the floor,
 * never on a scan of its own tables (a bomb would raise its own cap). `bounds` undefined: the original content.
 * @param {string} base @param {Record<string, any>} raw @param {any} [bounds]
 */
async function installSimBounds(base, raw, bounds) {
  let boundsMod;
  try {
    const spec = /^https?:|^file:/i.test(String(base))
      ? new URL('../../shared/plugins/officialBounds.js', base).href
      : simModule('/shared/plugins/officialBounds.js');
    boundsMod = await import(spec);
  } catch { return; }
  if (bounds === undefined) boundsMod.rememberOfficialBounds(raw);
  else boundsMod.installOfficialBounds(bounds && bounds.v === 1 ? bounds : null);
}

