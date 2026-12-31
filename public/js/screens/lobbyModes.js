import {loadPref} from '../store.js';
import {html,Icon} from '../ui/components.js';
import {t} from '../../../shared/i18n.js';

// The hub's 个人模拟 / 联合模拟 switch (the entries below it follow the side picked). The pick is remembered in this
// browser (`sp.pref.lobby.simGroup`), so coming back from a room or a match finds the same side instead of resetting
// to 个人模拟; a browser that never touched the switch follows the remembered mode card (`lobby.simulation`, the
// 独立模拟 / 同盟模拟 opened last), and a fresh one still starts on 个人模拟.

/**
 * 上一次在大厅点选的模拟方式：'solo'（个人模拟）或 'coop'（联合模拟）。
 * @returns {'solo'|'coop'}
 */
export function lobbyGroupPreference() {
  const saved = loadPref('lobby.simGroup', null);
  if (saved === 'solo' || saved === 'coop') return saved;
  const simulation = loadPref('lobby.simulation', null);
  return simulation === 'solo' || simulation === 'coop' ? simulation : 'solo';
}

export function LobbyModes({group='solo',onGroup,onSolo,onFast,onCreate,onFind,onInvite}) {
  const solo=group==='solo';
  return html`<section class="hub-entries hub-sim" aria-label=${t('模拟方式')}>
    <nav class="hub-sim__switch" aria-label=${t('模拟分类')}>
      ${[['solo',t('个人模拟'),'user'],['coop',t('联合模拟'),'users']].map(([key,label,icon])=>html`<button key=${key} type="button" aria-pressed=${group===key} onClick=${()=>onGroup?.(key)}><${Icon} name=${icon}/><span>${label}</span></button>`)}
    </nav>
    <div class="hub-sim__actions">
      <button type="button" class="hub-sim__invite" onClick=${onInvite}><span class="hub-sim__invite-art"><i></i><i></i><i></i></span><b>${t('模拟邀约')}</b></button>
      <button type="button" class="hub-sim__mode" disabled=${solo && !onFast} title=${solo?t('极速模拟'):t('创建同盟')} onClick=${solo?onFast:onCreate}>
        <span class="hub-sim__emblem">${solo?html`<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="currentColor" d="m25 3-12 22h10l-4 20 18-27H26l6-15z"/><path fill="currentColor" d="m10 5 5 6-5 6-5-6z"/></svg>`:html`<span class="hub-sim__diamonds">${[1,2,3,4].map(i=>html`<i key=${i}></i>`)}</span>`}</span><b>${solo?t('极速模拟'):t('同盟模拟')}</b>
      </button>
      <button type="button" class="hub-sim__mode hub-sim__mode--main" onClick=${solo?onSolo:onFind}>
        <span class="hub-sim__radar"><i></i></span><${Icon} name="user" class="hub-sim__person"/><b>${solo?t('独立模拟'):t('搜寻队友')}</b>
      </button>
    </div>
  </section>`;
}
