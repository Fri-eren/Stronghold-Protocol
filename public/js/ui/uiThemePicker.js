import { getUITheme, prepareUIThemes } from './uiThemes.js';
import { t, N_ } from '../../../shared/i18n.js';
import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { recoverImageError } from '../image.js';

const options = [
  { id: 'initial', name: N_('卫戍协议终端'), image: 'ac_n_initial' },
  { id: 'ursus', name: N_('乌萨斯齐心团'), image: 'ac_n_iron' },
  { id: 'closure', name: N_('“全能的”可露希尔'), image: 'ac_s_closur' },
];
export function UIThemePicker() {
  const [choice, setChoice] = useState(() => (window.__spUI?.id || getUITheme()));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const download = useRef(null);
  useEffect(() => () => download.current?.abort(), []);
  const active = window.__spUI?.id || getUITheme();
  const artBase = window.__spUI?.art || '/assets/ui-share-20261112/';
  const art = name => artBase + 'selector/' + name;
  const apply = async () => {
    if (choice === active || busy) return;
    setBusy(true); setStatus(t('正在准备界面资源…'));
    const controller = new AbortController();
    download.current = controller;
    try {
      await prepareUIThemes();
      await window.__spUI.prepare(choice, (done, total, p) => setStatus(window.__spUI.formatProgress?.(done, total, p)
        || t('正在准备界面资源 {done}/{total}', { done, total })), { signal: controller.signal });
      if (controller.signal.aborted) return;
      localStorage.setItem('sp.ui-theme.v1', choice);
      location.reload();
    } catch (error) {
      setStatus(error.name === 'AbortError' ? t('已暂停，已下载的资源会保留') : error.message || t('加载失败，请重试'));
    } finally {
      download.current = null;
      setBusy(false);
    }
  };
  return html`<div class="ui-theme-picker">
    <div class="ui-theme-options" role="radiogroup" aria-label=${t('界面主题')}>
      ${options.map(o => html`<button type="button" key=${o.id} role="radio" aria-checked=${choice === o.id}
        disabled=${busy} aria-label=${t(o.name)} class=${`ui-theme-card${choice === o.id ? ' is-selected' : ''}`}
        onClick=${() => { setChoice(o.id); setStatus(''); }}>
        <img crossorigin="anonymous" class="ui-theme-card__art" src=${artBase + 'theme-library/preview/theme-library/' + o.image + '-thumb.png'}
          alt="" loading="lazy" draggable="false" onError=${recoverImageError} />
        <span class="ui-theme-card__name">${t(o.name)}</span>
        ${active === o.id ? html`<img crossorigin="anonymous" class="ui-theme-card__applied" src=${art('variant_skin_applied_icon.png')} alt=${t('使用中')} onError=${recoverImageError} />` : null}
      </button>`)}
    </div>
    <p class="ui-theme-status" role="status">${status || (choice === active ? t('当前使用') : t('应用后重新载入界面'))}</p>
    <button type="button" class="ui-theme-apply" onClick=${apply} disabled=${busy || choice === active}>${busy ? t('加载中…') : choice === active ? t('已应用') : t('应用主题')}</button>
    ${busy ? html`<button type="button" class="ui-theme-pause" onClick=${() => download.current?.abort()}>${t('暂停下载')}</button>` : null}
  </div>`;
}
