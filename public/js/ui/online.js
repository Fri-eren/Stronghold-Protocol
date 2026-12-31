// Server online-player count, shown beside the latency pill on every screen outside a match (title, lobby, room).
// GET /api/online (server/http/routes.js) reads SessionRegistry.onlineCount — sessions with a live socket, not
// sessions still inside their reconnect window. The count is polled only while one of those screens is mounted:
// the game screen never renders <OnlinePill>, so a match shows latency alone.
import { html, Icon } from './components.js';
import { useEffect, useState } from '../../vendor/hooks.module.js';
import { t } from '../../../shared/i18n.js';

/** How often the pill re-reads the server's public count. */
export const ONLINE_POLL_MS = 20_000;

/**
 * Read `{ online }` from the public endpoint.
 * @param {Function} [fetchFn] injectable for tests
 * @returns {Promise<number|null>} a non-negative integer, or null for an older server / malformed answer
 */
export async function fetchOnlineCount(fetchFn = (...args) => globalThis.fetch(...args)) {
  const res = await fetchFn('/api/online', { cache: 'no-store', headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  const online = body?.online;
  return Number.isFinite(online) && online >= 0 ? Math.floor(online) : null;
}

/**
 * The online count as a pill next to <PingPill>: a people glyph, the number and the unit 在线.
 * Keeps the last count across a failed poll; '--' until the first answer.
 * @param {{ class?: string, intervalMs?: number, fetchFn?: Function }} props
 */
export function OnlinePill({ class: cls, intervalMs = ONLINE_POLL_MS, fetchFn }) {
  const [online, setOnline] = useState(null);
  useEffect(() => {
    let alive = true;
    let timer = null;
    const tick = async () => {
      // A hidden tab does not need the figure; the next visible timer tick picks it up.
      if (globalThis.document?.visibilityState === 'hidden') {
        if (alive) timer = setTimeout(tick, intervalMs);
        return;
      }
      try {
        const next = await fetchOnlineCount(fetchFn);
        if (alive && next != null) setOnline(next);
      } catch { /* unreachable / rate-limited: keep the last figure */ }
      if (alive) timer = setTimeout(tick, intervalMs);
    };
    tick();
    return () => { alive = false; if (timer != null) clearTimeout(timer); };
  }, [intervalMs, fetchFn]);
  const known = Number.isFinite(online);
  return html`<span class=${`ping ping--online${cls ? ` ${cls}` : ''}`}
    title=${known ? t('当前在线 {n} 人', { n: online }) : t('在线')}>
    <${Icon} name="users" class="ping__icon" />
    <span class="ping__value">${known ? Math.min(99999, online) : '--'}</span><span class="ping__unit">${t('在线')}</span>
  </span>`;
}
