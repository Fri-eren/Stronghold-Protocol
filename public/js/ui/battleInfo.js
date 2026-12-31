import { html, Icon, Modal } from './components.js';
import { UnitThumb, makeLookups } from './gameComponents.js';
import { matchInfoModel, DiyBannedLine } from './matchInfo.js';
import { data } from '../data.js';
import { openingArt, SectionHeading, BondBadge, SoloMap, SoloEnemyInfo } from '../screens/soloOpening.js';
import { t } from '../../../shared/i18n.js';

/** Full-screen in-match overview, using the same match data as the opening briefing. */
export function BattleInfo({ pub, priv, onClose, onChess }) {
  const gd = makeLookups();
  const model = matchInfoModel(pub, { bonds: gd.list('bonds'), chess: gd.chess,
    mode: gd.config?.modes?.[pub?.modeId], config: gd.config, priv, diyData: { chess: data.get('chess'), backups: gd.backups } });
  const grouped = new Set();
  const rows = model.bonds.filter(b => model.stateOf(b.bondId)).map(b => {
    const ids = model.banned.filter(id => gd.chess(id)?.bonds?.includes(b.bondId) || b.visibleMembers?.includes(id));
    ids.forEach(id => grouped.add(id));
    return { bond: b, ids };
  }).filter(row => row.ids.length);
  const other = model.banned.filter(id => !grouped.has(id));
  if (other.length) rows.push({ bond: null, ids: other });
  const units = ids => [...ids].sort((a, b) => (gd.chess(b)?.tier || 0) - (gd.chess(a)?.tier || 0)).map(id => html`
    <button key=${id} type="button" class="solo-banned-unit" title=${gd.chess(id)?.name} onClick=${() => { onClose(); onChess(id); }}>
      <${UnitThumb} id=${id} ownerId=${null} size="md" />
      <i aria-label=${t('本局禁用')}><${Icon} name="user" /><${Icon} name="close" /></i>
    </button>`);
  return html`<${Modal} open=${true} onClose=${onClose} title=${t('本局信息')} class="battle-info-modal" veilClass="battle-info-veil" utility=${true}>
    <div class="edrawer battle-info" style=${openingArt(gd.m)}>
      <header class="battle-info__top"><span aria-hidden="true">▰▰ STRONGHOLD PROTOCOL<small>COLLABORATIVE SYSTEM</small></span>
        <button type="button" class="edrawer__close" aria-label=${t('关闭')} onClick=${onClose}><${Icon} name="close" /></button>
      </header>
      <div class="battle-info__layout">
        <main class="battle-info__scroll">
          <${SectionHeading} gd=${gd} title=${t('核心盟约')} kind="temp_bond" />
          <div class="battle-info__bonds">${model.core.map(b => html`<${BondBadge} key=${b.bondId} bond=${b} off=${!!model.stateOf(b.bondId)} />`)}</div>
          <${SectionHeading} gd=${gd} title=${t('附加盟约')} kind="perm_bond" note=${model.addon.some(b => model.stateOf(b.bondId) || model.perBond.get(b.bondId)) ? t('部分盟约所含干员阵容不完整') : null} />
          <div class="battle-info__bonds">${model.addon.map(b => html`<${BondBadge} key=${b.bondId} bond=${b} off=${!!model.stateOf(b.bondId)} />`)}</div>
          <${SectionHeading} gd=${gd} title=${t('本局禁用干员')} kind="chess" />
          ${rows.map((row, index) => html`<section key=${row.bond?.bondId || index} class="solo-ban-row" data-banned-bond=${row.bond?.bondId}>
            ${row.bond ? html`<${BondBadge} bond=${row.bond} off=${true} />` : html`<span></span>`}
            <div class="solo-ban-row__units">${units(row.ids)}</div>
          </section>`)}
          ${!model.banned.length ? html`<p class="battle-info__empty">${t('本局没有禁用干员')}</p>` : null}
          <${DiyBannedLine} model=${model} />
        </main>
        <aside class="battle-info__enemy"><${SoloMap} stage=${gd.stage(pub?.stageId)} /><${SoloEnemyInfo} pub=${pub} gd=${gd} />
          <div class="battle-info__footer" aria-hidden="true"><${Icon} name="rook" /> STRONGHOLD PROTOCOL</div>
        </aside>
      </div>
    </div>
  <//>`;
}
