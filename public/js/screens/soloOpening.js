import { useEffect, useMemo, useRef, useState } from '../../vendor/hooks.module.js';
import { html, Button, Icon, Modal, TierChip } from '../ui/components.js';
import { BandIcon, BondGlyph, UnitThumb, OperatorImage, RichText, Img, useGameData } from '../ui/gameComponents.js';
import { StepHeader, ExitModal } from '../ui/matchChrome.js';
import { MatchEnemies } from '../ui/matchEnemies.js';
import { BriefingMap } from '../ui/briefingMap.js';
import { act } from '../ui/gameActions.js';
import { allowedBands } from './bandDraft.js';
import { diyData } from './diy.js';
import { loadoutStore } from '../ui/loadoutSync.js';
import { candidatesFromSlots, readDiyCandidates, sanitizeDiyCandidates } from '../ui/diyModel.js';
import { useStore } from '../store.js';
import { SOLO_PICK_LIMIT, SOLO_ROSTER_LIMIT, soloCandidateRecord, soloCandidateBanned, soloSelectedPicks } from '../../../shared/soloSetup.js';
import { bondBanContext } from '../../../shared/bondBans.js';
import { t } from '../../../shared/i18n.js';
import { assets } from '../assets.js';
import { boardArtListed, loadThree, loadBoardPack, loadScenePack, watchMapArt, webgl2Available } from '../render/board3d/load.js';
import { BoardScene } from '../render/board3d/scene.js';
import { presetCamera } from '../render/projection.js';
import { stageForKind } from '../../../shared/stageVariant.js';
import { areaFor } from '../render/board3d/layout.js';
import { uiUrl, enemyIconUrl, factionIconUrl } from '../ui/assetUrls.js';
import { INITIAL_THEME_ART, INITIAL_THEME_REPLACEMENTS } from '../ui/initialThemeArt.js';
import { factionTypes } from '../ui/gameLogic.js';
import { recoverImageError } from '../image.js';

export function openingArt(manifest) {
  const keys = {
    backdrop: 'autochess/img_bkg', mountain: 'battleReady/bg_mountain1', panel: 'bandChoose/player_list_back',
    radar: 'bandChoose/player_list_dec_back', detail: 'bandChoose/team_info_back', confirm: 'autochess/btn_confirm',
    banner: 'autochess/background_pre_initial', tier5: 'autochess/diy_choose_level_icon_5_g', tier6: 'autochess/diy_choose_level_icon_6_g',
    chosen: 'bandChoose/team_info_selected_big_icon',
  };
  return Object.entries(keys).flatMap(([name, key]) => {
    const url = uiUrl(manifest, key);
    return url ? [`--solo-art-${name}:url(${JSON.stringify(url)})`] : [];
  }).join(';');
}

export function EmptySquad({ tier }) {
  return html`<div class="solo-empty">
    <svg viewBox="0 0 126 100" aria-hidden="true"><circle cx="57" cy="28" r="13" fill="currentColor" />
      <path d="M43 45h28l11 11 15-15 9 10-22 28-14-12v30H43V68L30 79 9 51l10-10 16 15z" fill="currentColor" />
      <path d="M91 6h28v29H91z" fill="none" stroke="currentColor" stroke-width="3" /><circle cx="105" cy="20" r="9" fill="none" stroke="currentColor" stroke-width="2" />
      <path d="M103 16h4v11h-4zm0-4h4v3h-4z" fill="currentColor" />
    </svg><span>${t('尚不存在{tier}阶自选编队', { tier })}</span>
  </div>`;
}

function ScenePreview({ stage, large = false }) {
  const host = useRef(null);
  const [renderedStage, setRenderedStage] = useState(null);
  useEffect(() => {
    const variant = stageForKind(stage, 'normal');
    if (!variant || !webgl2Available(true)) return;
    let view = null, observer = null;
    const sceneId = variant.sceneId || variant.id;
    const resize = () => {
      if (!view || !host.current) return;
      const width = host.current.clientWidth, height = host.current.clientHeight;
      if (!width || !height) return;
      view.resize(width, height);
      // Match the playable board's shop-collapsed rest camera and stage overrides.
      const camera = presetCamera('prep', { width, height }, { shop: false, config: variant.config || stage.config });
      view.render(camera, 1); view.render(camera, 1.1);
    };
    const stop = watchMapArt(async () => {
      if (!await boardArtListed(assets)) return null;
      const [T, pack, scene] = await Promise.all([loadThree(), loadBoardPack(assets), loadScenePack(assets, variant.sceneId || variant.id)]);
      return T && pack && scene ? { T, pack, scene } : null;
    }, ({ T, pack, scene }) => {
      if (!host.current) return false;
      if (!view) {
        view = new BoardScene(T, pack, { shadows: false });
        view.setArea(areaFor('prep', variant));
        view.setStage(variant);
        host.current.appendChild(view.renderer.domElement);
        observer = new ResizeObserver(resize);
        observer.observe(host.current);
      }
      view.setScenePack(variant.id, scene, sceneId);
      resize();
      setRenderedStage(stage);
      return !scene.incomplete;
    });
    return () => { stop(); observer?.disconnect(); view?.renderer.domElement.remove(); view?.destroy(); };
  }, [stage]);
  return html`<div class=${`solo-scene${large ? ' is-large' : ''}`}>
    <div class="solo-scene__canvas" ref=${host} aria-hidden="true"></div>
    ${!stage || renderedStage !== stage ? html`<div class="solo-scene__fallback"><${BriefingMap} stage=${stage} /></div>` : null}
  </div>`;
}

export function SoloMap({ stage }) {
  const [open, setOpen] = useState(false);
  return html`<div class="solo-map"><${ScenePreview} stage=${stage} />
    <button class="solo-map__zoom" type="button" aria-label=${t('查看战场')} onClick=${() => setOpen(true)}><${Icon} name="search" /></button>
    <${Modal} open=${open} onClose=${() => setOpen(false)} title=${stage?.name || t('战场')} width="1000px" class="solo-map-modal" utility=${true}>
      ${open ? html`<${ScenePreview} stage=${stage} large=${true} />` : null}
    <//>
  </div>`;
}

export function SoloEnemyInfo({ pub, gd }) {
  const [open, setOpen] = useState(false);
  const boss = gd.boss(pub.bossId);
  const enemy = boss ? gd.enemy(boss.enemyKey) : null;
  const name = boss?.name || enemy?.name || t('未知领袖');
  const types = factionTypes(pub.factions);
  return html`<section class="solo-encounter">
    <button type="button" class="solo-leader" onClick=${() => setOpen(true)} aria-label=${name}>
      <span class="solo-leader__portrait"><${Img} src=${boss ? enemyIconUrl(gd.m, boss.enemyKey) : null} alt=${name} /></span>
      <span class="solo-leader__body"><span class="solo-leader__tag">${t('敌方领袖')}</span><b>${name}</b></span>
    </button>
    <div class="solo-enemy-types">${types.map(type => {
      const info = gd.factions?.types?.[type];
      return html`<button type="button" class="solo-enemy-type" key=${type} title=${info?.desc || info?.name || type} onClick=${() => setOpen(true)}>
        <${Img} src=${factionIconUrl(gd.m, info?.icon)} alt="" /><span>${info?.name || type}</span>
      </button>`;
    })}</div>
    <${Modal} open=${open} onClose=${() => setOpen(false)} title=${t('本局遭遇敌方')} class="solo-enemy-modal" width="850px" utility=${true}>
      ${open ? html`<${MatchEnemies} pub=${pub} gd=${gd} idScope="solo-enemy-detail" />` : null}
    <//>
  </section>`;
}

export function SectionHeading({ gd, title, kind, note = null }) {
  const banner = INITIAL_THEME_REPLACEMENTS['ac/outer/img_group_title.png'];
  const icon = INITIAL_THEME_REPLACEMENTS[`ac/outer/img_title_icon_${kind}.png`] || uiUrl(gd.m, `autochess/img_title_icon_${kind}`);
  const hint = INITIAL_THEME_REPLACEMENTS['ac/outer/img_bond_title_tip_bkg.png'];
  return html`<h2 class="solo-section" style=${`--solo-art-section:url(${JSON.stringify(banner)})`}>
    <${Img} src=${icon} /><span>${title}</span>
    ${note ? html`<small><${Img} src=${hint} fallback=${html`<${Icon} name="users" />`} />${note}</small>` : null}
  </h2>`;
}

export function BondBadge({ bond, off = false }) {
  const plate = INITIAL_THEME_REPLACEMENTS[off ? 'ac/outer/img_bond_banned_bkg.png' : 'ac/outer/img_bond_bkg.png'];
  const ban = INITIAL_THEME_REPLACEMENTS['ac/outer/img_bond_banned.png'];
  const icon = INITIAL_THEME_ART[`icon_${bond?.bondId}`];
  return html`<span class=${`solo-bond${off ? ' is-off' : ''}`} title=${bond?.name}>
    <span class="solo-bond__disc">
      <${Img} class="solo-bond__plate" src=${plate} />
      <${BondGlyph} bondId=${bond?.bondId} preferredSrc=${icon} />
      ${off ? html`<span class="solo-bond__ban"><${Img} src=${ban} fallback=${html`<${Icon} name="users" />`} /></span>` : null}
    </span><b>${bond?.name}</b>
  </span>`;
}

function BannedByBond({ pub, gd }) {
  const banned = new Set(pub.bannedChess || []);
  const off = new Set(pub.soloSetup.off);
  const rows = gd.list('bonds').filter(b => off.has(b.bondId));
  return html`<section class="solo-banned"><${SectionHeading} gd=${gd} title=${t('本局禁用干员')} kind="chess" />
    ${rows.map(b => {
      const list = [...banned].map(id => gd.chess(id)).filter(c => c?.bonds?.includes(b.bondId)).sort((a, z) => z.tier - a.tier);
      return list.length ? html`<div class="solo-ban-row" key=${b.bondId}>
        <${BondBadge} bond=${b} off=${true} /><div class="solo-ban-row__units">${list.map(c => html`<span class="solo-banned-unit" key=${c.chessId} title=${c.name}>
          <${UnitThumb} id=${c.chessId} size="md" dim=${true} /><i><${Icon} name="user" /><${Icon} name="close" /></i>
        </span>`)}</div></div>` : null;
    })}
    ${!banned.size ? html`<p>${t('本局没有禁用干员')}</p>` : null}
  </section>`;
}

function SoloInfo({ pub, gd, busy = false, readOnly = false, onGroup = null }) {
  const off = new Set(pub.soloSetup.off);
  const fastActive = pub.difficulty === 'FUNNY' ? gd.config?.modes?.mode_single_funny?.activeBondIds : null;
  return html`<div class="solo-info-content">
    <${SectionHeading} gd=${gd} title=${t('核心盟约')} kind="temp_bond" />
    ${!readOnly ? html`<p class="solo-instruction">${t('请选择一组核心盟约保留其干员。未选组的干员将按禁用规则移出卡池，盟约仍可激活。')}</p>` : null}
    <div class="solo-bond-groups" role="group" aria-label=${t('选择保留干员的盟约组')}>
      ${pub.soloSetup.groups.map((group, index) => html`<button type="button" key=${index} data-solo-group=${index}
        class=${`solo-bond-group${pub.soloSetup.selected === index ? ' is-selected' : ''}`} aria-pressed=${pub.soloSetup.selected === index}
        disabled=${busy || readOnly} onClick=${() => onGroup?.(index)}>
        <span class="solo-bond-group__list">${group.map(id => html`<${BondBadge} key=${id} bond=${gd.bond(id)} off=${off.has(id)} />`)}</span>
        <span class="solo-bond-group__status">${pub.soloSetup.selected === index ? t('已选定') : t('本局禁用干员')}</span>
      </button>`)}
    </div>
    <${SectionHeading} gd=${gd} title=${t('附加盟约')} kind="perm_bond" note=${t('部分盟约所含干员阵容不完整')} />
    <div class="solo-addon-list">${gd.list('bonds').filter(b => !b.isCore && (!fastActive || fastActive.includes(b.bondId))).map(b => html`<${BondBadge} key=${b.bondId} bond=${b} off=${off.has(b.bondId)} />`)}</div>
    <${BannedByBond} pub=${pub} gd=${gd} />
  </div>`;
}

export function OpeningDiy({ pub, priv, busy, gd, onConfirm, ready = false, status = null }) {
  const kitted = useStore(s => s.diyKitted, Object.is, loadoutStore);
  const localRoster = useStore(s => s.diyVersion === pub.version ? s.diyCandidates : null, Object.is, loadoutStore);
  const D = diyData();
  const { soloRoster, soloRosterSaved, diy } = priv || {};
  const roster = useMemo(() => soloRosterSaved
    ? sanitizeDiyCandidates(soloRoster, D, kitted)
    : localRoster ? sanitizeDiyCandidates(localRoster, D, kitted)
      : readDiyCandidates(pub.version || 'act3autochess@V3_1', soloRoster || candidatesFromSlots(diy, D), D, kitted),
  [pub.version, soloRoster, soloRosterSaved, soloRosterSaved ? null : diy, D.chess, D.backups, kitted, localRoster]);
  const [selected, setSelected] = useState({ 5: [], 6: [] });
  const rosterKey = JSON.stringify(roster);
  useEffect(() => { setSelected({ 5: [], 6: [] }); }, [rosterKey]);
  const off = new Set(pub.soloSetup?.off || pub.disabledBonds || []);
  const bans = bondBanContext(gd);
  const toggle = (tier, i) => {
    if (busy || ready) return;
    setSelected(old => ({ ...old, [tier]: old[tier].includes(i) ? old[tier].filter(x => x !== i)
      : old[tier].length < SOLO_PICK_LIMIT ? [...old[tier], i] : old[tier] }));
  };
  const active = ready ? candidatesFromSlots(diy, D) : null;
  const checked = soloSelectedPicks(roster, selected, D, off, kitted, bans);
  return html`<div class="solo-diy">
    <div class="solo-diy__toolbar"><span>${t('每阶最多选择2位干员，候选不足时可以直接继续')}</span></div>
    ${!('ok' in checked) ? html`<p class="solo-instruction">${t('所选干员重复或不可用，请调整选择')}</p>` : null}
    ${[5, 6].map(tier => html`<section class="solo-diy-tier" key=${tier} data-solo-tier=${tier}>
      <header><img crossorigin="anonymous" class="solo-diy-level" src=${uiUrl(gd.m, `autochess/diy_choose_level_icon_${tier}_g`)} alt="" aria-hidden="true" onError=${recoverImageError} /><${TierChip} tier=${tier} /><span>${t('{tier}阶自选编队', { tier })}</span><b><em>${(active || selected)[tier].length}</em>/${SOLO_PICK_LIMIT}</b><small>${t('候选 {n}/{max}', { n: roster[tier].length, max: SOLO_ROSTER_LIMIT })}</small></header>
      <div class="solo-candidates">
        ${roster[tier].map((pick, index) => {
          const rec = soloCandidateRecord(D, tier, pick), banned = soloCandidateBanned(D, tier, pick, off, bans);
          const order = ready ? active[tier].findIndex(p => p.charId === pick.charId) : selected[tier].indexOf(index);
          const chosen = order >= 0;
          return html`<div class=${`solo-candidate${chosen ? ' is-selected' : ''}${banned ? ' is-banned' : ''}`} key=${pick.charId}>
            <button type="button" data-candidate-index=${index} disabled=${busy || ready || banned} aria-pressed=${chosen}
              onClick=${() => toggle(tier, index)} title=${rec?.name}>
              <${OperatorImage} m=${gd.m} chess=${rec} /><b>${rec?.name || pick.charId}</b>
              ${banned ? html`<small>${t('本局禁用')}</small>` : chosen ? html`<small>${order + 1} · ${t('已选定')}</small>` : null}
            </button>
          </div>`;
        })}
      </div>
      ${!roster[tier].length ? html`<${EmptySquad} tier=${tier} />` : null}
    </section>`)}
    <footer class=${status ? 'solo-diy__footer alliance-diy-footer' : 'solo-diy__footer'}>${status}<${Button} variant="primary" size="xl" disabled=${busy || ready || !('ok' in checked)}
      onClick=${() => onConfirm(roster, selected)}>${ready ? t('已就绪') : t('准备就绪')}<//></footer>
  </div>`;
}

export function SoloOpeningScreen() {
  const pub = useStore(s => s.match.public), priv = useStore(s => s.match.private) || {};
  const myId = useStore(s => s.me.playerId);
  const gd = useGameData();
  const [busy, setBusy] = useState(null), [bandId, setBandId] = useState(null);
  const [exit, setExit] = useState(false), [infoOpen, setInfoOpen] = useState(false);
  const step = pub.phase === 'INFO_CHECK' ? 1 : pub.phase === 'BAND_DRAFT' ? 2 : 3;
  const bands = allowedBands(gd.list('bands'), 'SINGLE');
  const band = bandId ? gd.band(bandId) : null;
  const me = pub.players.find(p => p.playerId === myId);
  const stage = gd.stage(pub.stageId);
  const run = async (name, type, args) => {
    if (busy) return false;
    setBusy(name);
    try { return await act(type, args); } finally { setBusy(null); }
  };
  const titles = [t('确认本局信息'), t('选择策略'), t('确定自选编队')];
  const chooseBand = id => {
    setBandId(id);
    act('g.bandFocus', { bandId: id, draftId: pub.draft?.id, groupId: pub.draft?.groups?.[0]?.id || 1 });
  };
  return html`<div class=${`screen solo-opening solo-opening--step${step}${band ? ' has-band-detail' : ''}${pub.difficulty === 'FUNNY' ? ' solo-opening--fast' : ''}`} style=${openingArt(gd.m)}>
    <${StepHeader} step=${step} of=${3} title=${titles[step - 1]} micro="STRONGHOLD // SINGLE PROTOCOL" pub=${pub} onExit=${() => setExit(true)}
      modeTag=${pub.difficulty === 'FUNNY' ? html`<span class="solo-fast-tag"><${Img} class="icon" src=${uiUrl(gd.m, 'modeIcon/mode_funny_icon')} alt="" /><b>${t('极速模拟')}</b></span>` : null}
      extra=${step > 1 ? html`<${Button} variant="secondary" icon="search" onClick=${() => setInfoOpen(true)}>${t('本局信息')}<//>` : null}
      status=${!pub.deadline ? html`<span class="solo-untimed" aria-label=${t('不限时')}>∞<small>COUNTDOWN</small></span>` : null} />
    ${step === 1 ? html`<main class="solo-opening__info">
      <div class="solo-opening__scroll"><${SoloInfo} pub=${pub} gd=${gd} busy=${!!busy} onGroup=${group => run('bonds', 'g.soloBonds', { group, setupRevision: pub.setupRevision })} /></div>
      <aside class="solo-opening__enemy"><${SoloMap} stage=${stage} /><${SoloEnemyInfo} pub=${pub} gd=${gd} />
      </aside>
      <footer class="solo-info-footer"><${Button} variant="primary" size="xl" disabled=${!!busy || me?.ready} onClick=${() => run('ready', 'g.infoReady', { setupRevision: pub.setupRevision })}>${t('准备就绪')}<//></footer>
    </main>` : html`<main class="solo-opening__draft">
      <aside class="solo-player"><div class="solo-player__radar"></div><div class="solo-player__plate">
        <span class="solo-player__avatar"><${Icon} name="exit" /></span><div class="solo-player__identity"><b>${me?.name}</b><small>STRONGHOLD // DOCTOR</small></div>
        ${me?.bandId ? html`<${BandIcon} bandId=${me.bandId} size="md" />` : html`<span class="solo-player__waiting"><${Icon} name="hourglass" />${t('决策中')}</span>`}</div></aside>
      ${step === 2 ? html`<section class="solo-band-list">
        ${[1, 2].map(type => {
          const list = bands.filter(b => (b.bandType || 1) === type);
          return list.length ? html`<section key=${type}><h2><img crossorigin="anonymous" src=${uiUrl(gd.m, `autochess/img_title_icon_${type === 1 ? 'temp' : 'perm'}_bond`)} alt="" onError=${recoverImageError} /><span>${type === 1 ? t('泛用型策略') : t('盟约型策略')}</span></h2><div class="solo-band-grid">
            ${list.map(b => html`<button type="button" class=${`solo-band${bandId === b.bandId ? ' is-selected' : ''}`} key=${b.bandId} data-solo-band=${b.bandId}
              aria-label=${b.name} aria-pressed=${bandId === b.bandId} disabled=${!!busy} onClick=${() => chooseBand(b.bandId)}>
              <${BandIcon} bandId=${b.bandId} size="xl" /><span>${b.name}</span></button>`)}
          </div></section>` : null;
        })}
      </section>
      ${band ? html`<aside class="solo-band-detail"><${BandIcon} bandId=${band.bandId} size="xl" />
        <p class="solo-band-detail__hp">${t('初始生命值')}<b>${band.totalHp}</b></p><span class="solo-detail-label">TERM ID</span><h2>${band.name}</h2><span class="solo-detail-label">INTRO</span>
        <${RichText} as="p" text=${band.descRaw || band.desc} />
        <${Button} variant="primary" size="xl" disabled=${!!busy} onClick=${() => run('band', 'g.band', { bandId, draftId: pub.draft?.id, groupId: pub.draft?.groups?.[0]?.id || 1 })}>${t('确认选择')}<//>
      </aside>` : null}` : html`<${OpeningDiy} pub=${pub} priv=${priv} gd=${gd} busy=${!!busy} onConfirm=${async (roster, indices) => {
        if (await run('roster', 'g.soloRoster', { roster })) await run('confirm', 'g.soloDiy', { indices });
      }} />`}
    </main>`}
    <${Modal} open=${infoOpen} onClose=${() => setInfoOpen(false)} title=${t('本局信息')} width="1100px" class="solo-info-modal" utility=${true}>
      ${infoOpen ? html`<${SoloInfo} pub=${pub} gd=${gd} readOnly=${true} />` : null}
    <//>
    <${ExitModal} open=${exit} onClose=${() => setExit(false)} solo=${true} />
  </div>`;
}
