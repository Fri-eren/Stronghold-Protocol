/**
 * 乌萨斯齐心团 —— 商店外框。
 *
 * 商店本身的布局由宿主决定，这里只提供主题的"柜体"：
 *   - 钢板 + 铆钉角件（img_bg_2 四角）+ 底部危险条纹；
 *   - 展开/收起时用店内的官方节奏（shop_unfold 0.47s / shop_fold 0.33s）驱动 CSS 动画。
 *
 *   const frame = await mountUrsusShop(el);   // el 里放宿主商店
 *   frame.open();                              // shop_unfold
 *   frame.close();                             // shop_fold
 *   frame.flashCard(cardEl);                   // btn_upgrade_doublecheck_in 的反馈
 */
import { ursusArt } from './acUrsusTheme.js';

const CORNERS = ['tl', 'tr', 'bl', 'br'];

export function mountUrsusShop(el, opts) {
  const o = opts || {};
  el.classList.add('u-shop');
  el.dataset.state = o.open === false ? 'closed' : 'open';

  // 四角铆钉板
  for (const c of CORNERS) {
    if (el.querySelector(':scope > .u-shop__corner--' + c)) continue;
    const i = document.createElement('i');
    i.className = 'u-shop__corner u-shop__corner--' + c;
    i.setAttribute('aria-hidden', 'true');
    i.style.backgroundImage = 'url("' + ursusArt('matte_glow') + '")';
    el.appendChild(i);
  }
  if (!el.querySelector(':scope > .u-shop__tape')) {
    const t = document.createElement('i');
    t.className = 'u-shop__tape';
    t.setAttribute('aria-hidden', 'true');
    el.appendChild(t);
  }

  const play = function (kind) {
    el.dataset.anim = kind;
    void el.offsetWidth;
    el.classList.add('is-anim-' + kind);
    setTimeout(function () { el.classList.remove('is-anim-' + kind); }, kind === 'fold' ? 380 : 520);
  };

  const api = {
    el: el,
    open() { el.dataset.state = 'open'; play('unfold'); return api; },
    close() { el.dataset.state = 'closed'; play('fold'); return api; },
    toggle() { return el.dataset.state === 'open' ? api.close() : api.open(); },
    flashCard(card) {
      if (!card) return api;
      card.classList.remove('u-shop__flash');
      void card.offsetWidth;
      card.classList.add('u-shop__flash');
      return api;
    },
    setDisabled(on) { el.classList.toggle('is-disabled', !!on); return api; },
    destroy() {
      el.querySelectorAll(':scope > .u-shop__corner, :scope > .u-shop__tape').forEach(function (n) { n.remove(); });
      el.classList.remove('u-shop');
    },
  };
  return Promise.resolve(api);
}
