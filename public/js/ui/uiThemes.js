// UI-only profiles. The application keeps its current state, network and simulation modules.
import { sha256Hex } from '../../../shared/sha256.js';
import { t } from '../../../shared/i18n.js';
import { isUITheme } from '../../../shared/cosmetics.js';
import '../uiThemePreload.js';
export const UI_THEME_KEY = 'sp.ui-theme.v1';
export const UI_THEME_MANIFEST = '/ui-themes/20261113/manifest.json';
// Older clients saved the terminal selection as web.
const canonicalTheme = id => id === 'web' ? 'initial' : id;

export function getUITheme() {
  if (typeof document === 'undefined') return 'initial';
  const mounted = canonicalTheme(document.documentElement?.dataset?.uiProfile || document.documentElement?.dataset?.uiTheme);
  if (isUITheme(mounted)) return mounted;
  try {
    const id = canonicalTheme(localStorage.getItem(UI_THEME_KEY));
    return isUITheme(id) ? id : 'initial';
  } catch { return 'initial'; }
}

export const isClosureUI = () => getUITheme() === 'closure';
export const usesTerminalUI = () => getUITheme() !== 'ursus';
/**
 * Whether the terminal profile's stylesheet is in the document (startUITheme sets data-ui-profile before it links
 * them). Theme artwork that only exists as a CSS mask — the bitmap countdown digits, for one — must not be drawn on a
 * page that skipped the profile (the dev mock sets data-ui-theme="web" and links the plain sheets only).
 */
export const hasTerminalTheme = () => typeof document !== 'undefined'
  && document.documentElement?.dataset?.uiProfile === 'initial';
let ready;

export function prepareUIThemes() {
  if (ready) return ready;
  ready = (async () => {
    const response = await fetch(UI_THEME_MANIFEST, { cache: 'no-cache', signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(t('界面资源清单加载失败'));
    const manifest = await response.json();
    if (manifest.format !== 1 || !manifest.profiles?.initial || !Array.isArray(manifest.files)) throw new Error(t('界面资源清单格式错误'));
    window.__spThemeDigest = async (bytes) => sha256Hex(bytes);
    const loader = window.__spCreateThemePreloader(manifest, t);
    window.__spUI = { ...loader, id: getUITheme(), art: manifest.art, manifest, ready: false };
    return window.__spUI;
  })().catch((error) => { ready = null; throw error; });
  return ready;
}

export async function startUITheme() {
  const ui = await prepareUIThemes();
  const id = ui.id;
  document.documentElement.dataset.uiProfile = id;
  document.documentElement.dataset.uiTheme = id === 'ursus' ? 'web' : id;
  if (id === 'closure') document.documentElement.dataset.acTerminalTheme = 'ac_s_closur';
  else if (id === 'ursus') document.documentElement.dataset.acTerminalTheme = 'ac_n_iron';
  else document.documentElement.dataset.acTerminalTheme = 'ac_n_initial';
  const status = document.getElementById('boot-err');
  // Verify (and fill) the theme pack beside the first render, not in front of it. The same files are served by the
  // server, so the walk is an optimisation for later entries, not a precondition — holding the first screen and the
  // entry film behind 2178 file checks is what made a themed entry feel like a download. The picker still awaits it
  // (ui/uiThemePicker.js), and a warm cache makes it a few milliseconds (uiThemePreload.js records the verified pack).
  // …and started by the caller that knows when the entry is under way (main.js calls startPackWalk as the entry film
  // begins), never from the boot path itself: a browser that is merely idle at 0.3 s is not a browser done booting.
  // A timer is the fallback for a page whose film never runs (reduced motion, a resumed match, a test).
  let packStart = null;
  const startPackWalk = () => {
    if (!packStart) {
      // No progress text: this walk starts after the entry is already under way (the splash is gone or covered), so a
      // "正在检查已有资源 N/2178" line could only flash on a screen the player is leaving. The picker shows its own.
      packStart = ui.prepare(id);
      packStart.catch(() => {});
      ui.packReady = packStart;
    }
    return ui.packReady;
  };
  ui.startPackWalk = startPackWalk;
  ui.packReady = null;
  setTimeout(() => { startPackWalk(); }, 3000);
  // The existing resource-preload setting retains ownership of worker registration.
  // Communication deliberately keeps the game's original styles in both imported profiles.
  const css = [...ui.manifest.profiles[id].css, ...(id !== 'ursus' ? ['/css/ui-themes-bridge.css', '/css/emotes.css'] : []),
    '/css/screens/loadout-theme.css', '/css/screens/room-theme.css', '/css/screens/strategy-detail.css', '/css/screens/sweep-theme.css',
    '/css/screens/choice-theme.css', '/css/theme-mobile.css'];
  // Load in manifest order, not network completion order.
  const links = css.map((href) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = href; link.dataset.uiThemeStyle = id;
    const loaded = new Promise((resolve, reject) => {
      link.onload = resolve;
      link.onerror = () => reject(new Error(t('界面样式加载失败')));
    });
    document.head.append(link);
    return loaded;
  });
  await Promise.all(links);
  if (id !== 'ursus') {
    for (const link of document.querySelectorAll('link[rel="stylesheet"]:not([data-ui-theme-style])')) {
      // The optional web fonts arrive with their URL in data-href and no href until webFonts.js activates them
      // (index.html); an empty href is not a URL, and this loop must not fail the whole theme start over one.
      const href = link.getAttribute('href');
      if (!href) continue;
      // The served pages version their asset URLs (…/_v/<hash>/css/screens/game.css), so the base sheet is matched by
      // its tail, not by an exact path: with `===` it was never disabled and the web HUD's own .capsule / .gtop rules
      // kept painting under the theme (the 2026-11-27 capsule carried the web sheet's green ::before gradient).
      const pathname = new URL(href, document.baseURI).pathname;
      if (pathname.endsWith('/battle-reference.css') || pathname.endsWith('/css/screens/game.css')) link.disabled = true;
    }
  }
  if (id === 'closure') await import('./acTerminalTheme.js');
  if (id === 'ursus') {
    // 乌萨斯主题层（主题包 `themes/ursus`，2026-11-28 正确导入）：只预载贴图；装饰层按需由页面调用。
    const ursus = await import('./themes/ursus/acUrsusTheme.js');
    ursus.preloadUrsusArt();
    import('./matchPopups.js').then(mod => mod.preloadUrsusBanners()).catch(() => {});
  }
  if (id !== 'ursus') {
    const popups = await import('./themes/initial/matchPopups.js');
    popups.preloadPopupArt();
    const plates = await import('./themes/initial/bossPlates.js');
    plates.preloadBossPlateArt();
  }
  ui.ready = true;
  if (status) status.textContent = '';
}
