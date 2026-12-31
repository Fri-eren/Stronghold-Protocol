// The loadout drawer shares the live card's data readers, while keeping editable skills/modules.
import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html, TierChip, Modal } from '../ui/components.js';
import { Img, RichText, PromotionIcon } from '../ui/gameComponents.js';
import { profGlyphUrl, subProfIconUrl, bondIconUrl } from '../ui/assetUrls.js';
import { chessStatsBlock, GarrisonBlock } from '../ui/detailPanel.js';
import { statsPreview } from '../ui/loadoutStats.js';
import { chessOptions, effectiveChoice } from '../ui/loadoutModel.js';
import { formatBondEffect } from '../ui/richText.js';
import { SkillSection, ModuleSection } from './loadoutSections.js';
import { CultivationSection, cultivationView } from './cultivation.js';
import { SkinSection } from '../ui/skinPicker.js';
import { OperatorVoice } from '../ui/operatorVoice.js';
import { data } from '../data.js';
import { t } from '../../../shared/i18n.js';

const lookupChess = id => data.lookup('chess', id);

export function LoadoutDetail({ m, chess, golden, entries, ops, onChange, onOps, onReset, locked, level, onLevel,
  notOwned, diySelection = null, getChess = lookupChess, emptyLabel = null }) {
  const [tab, setTab] = useState('protocol');
  const [skinOpen, setSkinOpen] = useState(false);
  const body = useRef(null);
  useEffect(() => { setTab('protocol'); setSkinOpen(false); if (body.current) body.current.scrollTop = 0; }, [chess?.chessId, chess?.charId]);
  if (!chess) return emptyLabel ? html`<aside class="lo-detail lo-client-detail lo-detail--empty">${emptyLabel}</aside>` : null;
  const prototype = !!diySelection?.prototype;
  const pv = statsPreview(chess, golden, entries, level, getChess, ops);
  const opt = diySelection || chessOptions(chess, golden);
  const choice = diySelection || effectiveChoice(entries, chess, golden);
  const cv = cultivationView(chess.charId, ops);
  const garrisons = (pv.chess.garrisonIds || []).map(id => data.lookup('garrisons', id)).filter(Boolean);
  return html`<aside class="lo-detail lo-client-detail dpanel--chess" aria-label=${t('{name} 调配', { name: chess.name })}>
    <div class="lo-client-detail__head">
      <div class="didentity">
        <div class="didentity__name"><span>${chess.appellation || ''}</span><h3>${chess.name}</h3></div>
        <button type="button" class="lo-client-skin" aria-label=${t('皮肤')} onClick=${() => setSkinOpen(true)}>${t('皮肤')}</button>
        <div class="didentity__tier"><${TierChip} tier=${chess.tier} /><b>${chess.tier}${t('阶')}</b></div>
        <div class="didentity__class"><${Img} src=${profGlyphUrl(m, chess.profession)} /><${Img} src=${subProfIconUrl(m, chess)} /></div>
      </div>
      <div class="dpromotion" role="tablist" aria-label=${t('数值版本')}>
        ${[['normal', chess, t('初始')], ['elite', golden, t('精锐')]].map(([key, rec, label]) => html`<button key=${key} type="button" role="tab" aria-selected=${level === key} disabled=${!rec} class=${level === key ? 'is-current' : ''} onClick=${() => onLevel(key)}>
          <b>${label}</b><span><${PromotionIcon} m=${m} phase=${rec?.status?.phase} /><small>Lv.${rec?.status?.level ?? '—'}</small></span></button>`)}
      </div>
      ${chessStatsBlock({ rec: pv.record, chess: pv.chess })}
    </div>
    <nav class="ddetail-tabs" role="tablist" aria-label=${t('干员详情')}>
      ${[['protocol', t('卫戍协议')], ['skill', t('技能')], ['branch', t('分支+')]].map(([key, label]) => html`<button key=${key} type="button" role="tab" aria-selected=${tab === key} onClick=${() => setTab(key)}>${label}</button>`)}
    </nav>
    <div class="lo-client-detail__body" ref=${body}>
      ${tab === 'protocol' ? html`${garrisons.map(g => html`<${GarrisonBlock} key=${g.garrisonId} garrison=${g} m=${m} />`)}
        <section class="lo-client-bonds"><h3>${t('盟约')}</h3>${(pv.chess.bonds || chess.bonds || []).map(id => {
          const bond = data.lookup('bonds', id);
          return bond ? html`<article key=${id} class="lo-client-bond"><div><${Img} src=${bondIconUrl(m, id)} /><b>${bond.name}</b></div><${RichText} as="p" text=${formatBondEffect(bond, 0) || bond.descRaw || bond.desc || ''} /></article>` : null;
        })}</section>` : tab === 'skill' ? html`<${SkillSection} m=${m} chess=${chess} golden=${golden} skillOptions=${opt.skillOptions} skill=${choice.skill}
          level=${level} onLevel=${onLevel} onPick=${skill => onChange({ skill })} locked=${prototype} />
        ${prototype ? html`<p class="lo-locknote">${t('原型干员的技能与补位时一致，不可更改')}</p>` : null}`
      : html`<section class="lo-client-kit"><h3>${chess.subProfessionName || t('分支')}</h3><${RichText} text=${pv.trait} />${pv.talents.map((tal, i) => html`<div key=${i}><h4>${tal.name}</h4><${RichText} text=${tal.descRaw || tal.desc || ''} /></div>`)}</section>
        <${ModuleSection} m=${m} golden=${golden} moduleOptions=${opt.moduleOptions} module=${choice.module} onPick=${module => onChange({ module })}
          potential=${!prototype && cv.potentialOn ? cv.potential : null} locked=${prototype} />
        ${prototype ? html`<p class="lo-locknote">${t('原型干员没有潜能与练度')}</p>`
          : onOps ? html`<${CultivationSection} charId=${chess.charId} ops=${ops} onSet=${onOps} standIn=${notOwned} />` : null}
        ${diySelection ? html`<${OperatorVoice} charId=${chess.charId} />` : null}`}
      ${notOwned ? html`<p>${t('当前标记为未持有，调配在改回持有后生效')}</p>` : null}
      ${locked ? html`<p>${t('本局已锁定，修改将在下一局生效')}</p>` : null}
      ${onReset ? html`<button type="button" class="lo-client-reset" onClick=${onReset}>${t('恢复默认')}</button>` : null}
    </div>
    <${Modal} open=${skinOpen} onClose=${() => setSkinOpen(false)} title=${t('皮肤')} width="900px" utility=${true} class="lo-skin-modal">
      ${skinOpen ? html`<${SkinSection} chess=${diySelection ? { ...chess, chessId: chess.charId } : chess} />` : null}
    <//>
  </aside>`;
}
