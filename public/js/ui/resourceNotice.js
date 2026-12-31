// 资源包下载说明 —— 只在只发必备资源的部署（SP_RESOURCE_TIERS）上出现：
// 服务器不再发可选资源，完整包从 QQ 群或 B 站动态获取。玩家首次进入该服务器时自动弹一次（按浏览器 + 站点记录），
// 之后可以从预载面板「预载范围」右侧的「说明」再次打开。与公告系统无关。
import { html, Button, Modal } from './components.js';
import { createStore, useStore } from '../store.js';
import { useEffect, useState } from '../../vendor/hooks.module.js';
import { t } from '../../../shared/i18n.js';
import { toast } from './toasts.js';
import { RESOURCE_DOWNLOAD_URL, RESOURCE_NOTICE_QQ, hasSeenResourceNotice, markResourceNoticeSeen } from './resourceNoticeStorage.js';

export { RESOURCE_DOWNLOAD_URL, RESOURCE_DOWNLOAD_URLS, RESOURCE_NOTICE_QQ, hasSeenResourceNotice, markResourceNoticeSeen } from './resourceNoticeStorage.js';

const noticeUi = createStore({ open: false });

export const openResourceNotice = () => noticeUi.set({ open: true });
export const closeResourceNotice = () => noticeUi.set({ open: false });

/**
 * Auto-open once per browser/server, only when the deployment is essential-only (`/healthz` `resources.restricted`).
 * @param {boolean} restricted
 * @returns {boolean} whether the notice was opened now
 */
export function maybeOpenResourceNotice(restricted) {
  if (!restricted || hasSeenResourceNotice()) return false;
  markResourceNoticeSeen();
  openResourceNotice();
  return true;
}

/** Put the group number on the clipboard; the manager's notice must work without a secure-context clipboard too. */
async function copyQQ() {
  const text = RESOURCE_NOTICE_QQ;
  try {
    await navigator.clipboard.writeText(text);
    toast(t('已复制 QQ 群号：{qq}', { qq: text }), 'success');
    return;
  } catch { /* fall through to execCommand */ }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    if (!ok) throw new Error('copy rejected');
    toast(t('已复制 QQ 群号：{qq}', { qq: text }), 'success');
  } catch {
    toast(t('复制失败，请手动复制群号：{qq}', { qq: text }), 'warn');
  }
}

/** The notice modal (the app root mounts one instance; the manager's 说明 opens the same store). */
export function ResourceNotice() {
  const open = useStore((s) => s.open, Object.is, noticeUi);
  const [packs, setPacks] = useState(null);
  // A deployment that serves whole packages from its CDN prefetches them in 预载资源管理; the notice then only points
  // there instead of offering ZIP downloads the player has to import by hand.
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    fetch('/api/resource-packages', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (live) setPacks(d?.enabled && d.urls ? d : null); })
      .catch(() => { if (live) setPacks(null); });
    return () => { live = false; };
  }, [open]);
  if (!open) return null;
  const close = () => { markResourceNoticeSeen(); closeResourceNotice(); };
  return html`<${Modal} open=${open} onClose=${close} title=${t('资源包下载说明')} micro="RESOURCE NOTICE"
    class="resource-notice" utility=${true} width="8rem" actions=${html`
      <${Button} variant="secondary" icon="copy" onClick=${copyQQ}>${t('复制QQ群')}<//>
      <${Button} variant="secondary" onClick=${close}>${t('关闭')}<//>`}>
    <p>${t('本服务器已关闭「仅必备资源包」以外资源的下载。')}</p>
    ${packs ? html`
      <p>${t('本服务器已配置 CDN 资源包：点「开始预载」会自动按已选范围下载并导入，不需要手动选择文件。')}</p>
    ` : html`
      <p>${t('如需完整资源，可以加入 QQ 群 {qq}，或点击下方按钮前往下载页。', { qq: RESOURCE_NOTICE_QQ })}</p>
      <div class="resource-notice__links">
        <${Button} variant="primary" icon="link" onClick=${() => globalThis.open?.(RESOURCE_DOWNLOAD_URL, '_blank', 'noopener,noreferrer')}>${t('下载资源包')}<//>
      </div>
    `}
    <p>${t('如果你已经下载并导入资源包，请忽略本提示。')}</p>
  <//>`;
}
