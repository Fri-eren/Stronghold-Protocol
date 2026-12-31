// The alliance opening shares the solo layout, while match state stays authoritative.
import { useEffect, useState } from '../../vendor/hooks.module.js';
import { html, Button, Icon, AvatarFrame, Modal } from '../ui/components.js';
import { BandIcon, UnitThumb, Img, useGameData } from '../ui/gameComponents.js';
import { useAccount, AccountTag } from '../ui/accounts.js';
import { NameCardLayer } from '../ui/namecards.js';
import { StepHeader, ExitModal } from '../ui/matchChrome.js';
import { matchInfoModel } from '../ui/matchInfo.js';
import { sortedPlayers } from '../ui/gameLogic.js';
import { openingArt, SectionHeading, BondBadge, OpeningDiy } from './soloOpening.js';
import { useStore } from '../store.js';
import { data } from '../data.js';
import { act } from '../ui/gameActions.js';
import { cardContext, cardOperators, seatPortrait } from '../ui/seatArt.js';
import { t } from '../../../shared/i18n.js';

export function AllianceInfo({ pub, priv, gd }) {
  const model = matchInfoModel(pub, { bonds: gd.list('bonds'), chess: gd.chess,
    mode: gd.config?.modes?.[pub.modeId], config: gd.config, priv, diyData: { chess: data.get('chess'), backups: data.get('backups') } });
  const visibleBonds = (bonds) => bonds.filter(b => !model.sets.off.has(b.bondId))
    .sort((a, b) => Number(!!model.stateOf(a.bondId)) - Number(!!model.stateOf(b.bondId)));
  const core = visibleBonds(model.core);
  const incompleteNote = t('部分盟约所含干员阵容不完整');
  const rows = model.bonds.filter(b => model.banned.some(id => gd.chess(id)?.bonds?.includes(b.bondId)));
  return html`<div class="solo-info-content alliance-info">
    <${SectionHeading} gd=${gd} title=${t('核心盟约')} kind="temp_bond"
      note=${core.some(b => model.stateOf(b.bondId) || model.perBond.get(b.bondId)) ? incompleteNote : null} />
    <div class="alliance-bonds">${core.map(b => html`<${BondBadge} key=${b.bondId} bond=${b} off=${!!model.stateOf(b.bondId)} />`)}</div>
    <${SectionHeading} gd=${gd} title=${t('附加盟约')} kind="perm_bond" note=${incompleteNote} />
    <div class="solo-addon-list">${visibleBonds(model.addon).map(b => html`<${BondBadge} key=${b.bondId} bond=${b} off=${!!model.stateOf(b.bondId)} />`)}</div>
    <section class="solo-banned"><${SectionHeading} gd=${gd} title=${t('本局禁用干员')} kind="chess" />
      ${rows.map(b => html`<div class="solo-ban-row" key=${b.bondId}>
        <${BondBadge} bond=${b} off=${true} /><div class="solo-ban-row__units">${model.banned.filter(id => gd.chess(id)?.bonds?.includes(b.bondId)).map(id => html`<span class="solo-banned-unit" key=${id} title=${gd.chess(id)?.name}>
          <${UnitThumb} id=${id} size="md" dim=${true} /><i><${Icon} name="user" /><${Icon} name="close" /></i>
        </span>`)}</div></div>`)}
      ${!model.banned.length ? html`<p>${t('本局没有禁用干员')}</p>` : null}
    </section>
  </div>`;
}

function AlliancePlayer({ player, myId, picked, current }) {
  const account = useAccount(player.isBot ? null : player.playerId);
  return html`<div class=${`solo-player__plate alliance-player${player.playerId === myId ? ' is-self' : ''}${current ? ' is-current' : ''}`}>
    <${NameCardLayer} card=${account?.card} />
    <${AvatarFrame} name=${player.name} src=${account?.avatar || undefined} seat=${player.seat} bot=${player.isBot} self=${player.playerId === myId} />
    <div class="solo-player__identity"><b>${player.name}<${AccountTag} playerId=${player.isBot ? null : player.playerId} /></b><small>STRONGHOLD PROTOCOL</small></div>
    ${picked ? html`<${BandIcon} bandId=${picked} size="md" />` : html`<span class="solo-player__waiting"><${Icon} name=${current ? 'hourglass' : 'dots'} />${current ? t('决策中') : ''}</span>`}
  </div>`;
}

export function AlliancePlayers({ players, myId, draft = null }) {
  return html`<aside class="solo-player alliance-players"><div class="solo-player__radar"></div><div class="alliance-players__list">
    ${players.map(p => html`<${AlliancePlayer} key=${p.playerId} player=${p} myId=${myId} picked=${draft?.picks.get(p.playerId) || p.bandId} current=${draft?.turnPid === p.playerId} />`)}
  </div></aside>`;
}

export function AllianceReady({ players }) {
  return html`<span class="alliance-ready" title=${t('已就绪')}><span>${players.map(p => html`<${Icon} key=${p.playerId} name="user" class=${p.ready ? 'is-on' : ''} />`)}</span>
    <b>${t('已就绪')} ${players.filter(p => p.ready).length}/${players.length}</b></span>`;
}

export function AllianceReadySplash() {
  const room = useStore(s => s.room), myId = useStore(s => s.me.playerId), gd = useGameData();
  const [visible, setVisible] = useState(true);
  useEffect(() => { const timer = setTimeout(() => setVisible(false), 1400); return () => clearTimeout(timer); }, []);
  if (!visible) return null;
  const seats = (room?.seats || []).filter(Boolean), context = { ...cardContext(cardOperators(gd.list('chess'))), m: gd.m };
  return html`<div class="alliance-ready-splash" role="status" aria-label=${t('准备就绪')}>
    <div class="alliance-ready-splash__cards">${seats.map(p => html`<div class="alliance-ready-splash__card" key=${p.playerId}>
      <${Img} src=${seatPortrait(p, context)} alt="" /><${AlliancePlayer} player=${p} myId=${myId} />
    </div>`)}</div><h2>${t('准备就绪')}!</h2><span>▦ STRONGHOLD PROTOCOL</span>
  </div>`;
}

/** Third-season alliance step 3: select the personal squad and confirm it. */
export function AllianceDiyScreen() {
  const pub = useStore(s => s.match.public), priv = useStore(s => s.match.private);
  const myId = useStore(s => s.me.playerId), gd = useGameData();
  const [busy, setBusy] = useState(false), [exit, setExit] = useState(false), [info, setInfo] = useState(false);
  const players = sortedPlayers(pub), me = players.find(p => p.playerId === myId);
  const ready = async (roster, indices) => {
    if (busy || !me || me.ready) return;
    setBusy(true);
    try { await act('g.allianceDiyReady', { roster, indices }); } finally { setBusy(false); }
  };
  return html`<div class="screen solo-opening solo-opening--step3 alliance-opening" style=${openingArt(gd.m)}>
    <${StepHeader} step=${3} of=${3} title=${t('确定自选编队')} micro="STRONGHOLD // COOPERATIVE PROTOCOL" pub=${pub} onExit=${() => setExit(true)}
      extra=${html`<${Button} variant="secondary" icon="search" onClick=${() => setInfo(true)}>${t('本局信息')}<//>`} />
    <main class="solo-opening__draft"><${AlliancePlayers} players=${players} myId=${myId} />
      <${OpeningDiy} pub=${pub} priv=${priv} gd=${gd} busy=${busy || !me} ready=${me?.ready}
        onConfirm=${ready} status=${html`<${AllianceReady} players=${players} />`} />
    </main>
    <${Modal} open=${info} onClose=${() => setInfo(false)} title=${t('本局信息')} width="1100px" class="solo-info-modal" utility=${true}>${info ? html`<${AllianceInfo} pub=${pub} priv=${priv} gd=${gd} />` : null}<//>
    <${ExitModal} open=${exit} onClose=${() => setExit(false)} solo=${false} />
  </div>`;
}
