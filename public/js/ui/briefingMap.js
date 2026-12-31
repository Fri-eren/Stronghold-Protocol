import {useState} from '../../vendor/hooks.module.js';
import {html,Icon,Modal} from './components.js';
import {stageForKind} from '../../../shared/stageVariant.js';
import {areaFor} from '../render/board3d/layout.js';
import {t} from '../../../shared/i18n.js';
export function mapPreviewCells(stage, kind = 'normal') {
  const variant = stageForKind(stage, kind);
  if (!variant?.rows || !variant?.tiles) return [];
  const areas = areaFor(kind, variant), cells = [];
  for (let r = 0; r < variant.rows.length; r++) {
    for (let c = 0; c < variant.rows[r].length; c++) {
      if (!areas.some(a => r >= a.r0 && r <= a.r1 && c >= a.c0 && c <= a.c1)) continue;
      const tile = variant.tiles[variant.rows[r][c]];
      if (tile) cells.push({ r, c, tile });
    }
  }
  return cells;
}
function MapGrid({stage, kind = 'normal'}) {
  const cells = mapPreviewCells(stage, kind);
  if (!cells.length) return html`<span>${t('战场信息待公布')}</span>`;
  const r0 = Math.min(...cells.map(x => x.r)), r1 = Math.max(...cells.map(x => x.r));
  const c0 = Math.min(...cells.map(x => x.c)), c1 = Math.max(...cells.map(x => x.c));
  return html`<svg class="brief-map__grid" viewBox=${`0 0 ${(c1-c0+1)*20} ${(r1-r0+1)*20}`} role="img" aria-label=${stage.name || t('战场')}>
    ${cells.map(({r,c,tile}) => {
      const key = tile.tileKey || tile.key;
      const fill = key === 'tile_end' ? '#4da7e8' : ['tile_start','tile_telout'].includes(key) ? '#df625c'
        : tile.buildable === 'RANGED' ? '#a5b2bd' : ['MELEE','ALL'].includes(tile.buildable) ? '#6c817c'
          : tile.groundPassable ? '#4c555e' : '#242b31';
      return html`<rect key=${`${r}:${c}`} x=${(c-c0)*20} y=${(r1-r)*20} width="19" height="19" fill=${fill}><title>${key} (${r}, ${c})</title></rect>`;
    })}
  </svg>`;
}
export function BriefingMap({stage}) {
  const [open,setOpen]=useState(false);
  const [kind,setKind]=useState('normal');
  return html`<div class="brief-map">
    <button type="button" class="brief-map__view" disabled=${!stage} onClick=${()=>{setKind('normal');setOpen(true);}} aria-label=${t('查看战场')}>
      <${MapGrid} stage=${stage}/><i><${Icon} name="search"/></i>
    </button>
    ${open?html`<${Modal} open=${true} onClose=${()=>setOpen(false)} title=${stage?.name || t('战场')}>
      <div class="brief-map__tabs">${['normal','unite','boss'].map((k,i)=>html`<button type="button" aria-pressed=${kind===k} onClick=${()=>setKind(k)}>${[t('作战'),t('联防'),t('最终攻势')][i]}</button>`)}</div>
      <${MapGrid} stage=${stage} kind=${kind}/><//>`:null}
  </div>`;
}
