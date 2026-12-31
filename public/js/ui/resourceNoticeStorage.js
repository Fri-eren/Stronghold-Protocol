// The one-time full-package notice for an essential-only deployment (SP_RESOURCE_TIERS). Storage helpers live here,
// without UI imports, so the seen-once rule stays unit-testable in Node.
export const RESOURCE_NOTICE_QQ = '981342556';
/** The three resource packages, served from the maintainer's CDN. */
export const RESOURCE_DOWNLOAD_URLS = Object.freeze({
  essential: 'https://cdn.friere.fun/essential.zip',
  recommend: 'https://cdn.friere.fun/recommend.zip',
  full: 'https://cdn.friere.fun/full.zip',
});
/** The public download page (Bilibili post) a non-deployment server points players at. */
export const RESOURCE_DOWNLOAD_URL = 'https://b23.tv/i2NBwnj';
const NOTICE_KEY_PREFIX = 'sp.resource-notice.';

/** One notice per browser and server: a different deployment (host) shows its own. */
export function resourceNoticeKey(host = '') {
  return NOTICE_KEY_PREFIX + String(host || '') + '.v1';
}

export function hasSeenResourceNotice(storage = globalThis.localStorage, host = globalThis.location?.host || '') {
  try { return storage?.getItem(resourceNoticeKey(host)) === '1'; } catch { return false; }
}

export function markResourceNoticeSeen(storage = globalThis.localStorage, host = globalThis.location?.host || '') {
  try { storage?.setItem(resourceNoticeKey(host), '1'); } catch { /* private mode: the notice simply returns next load */ }
}
