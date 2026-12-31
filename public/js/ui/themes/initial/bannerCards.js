import { useMemo } from '../../../../vendor/hooks.module.js';
import { t } from '../../../../../shared/i18n.js';
import { html } from '../../components.js';
import { roundDigits } from './matchPopups.js';
import { InitialBannerScene } from './bannerScene.js';
import { bannerSpecs } from './bannerSpec.js';

const round = 'container/panel_round/';
const funds = 'container/panel_sources/';
const countdown = 'container/round_countdown';

export function InitialRoundCard({ round: number, gain, sub, watching, onDone }) {
  const roundLabel = t('回合');
  const fundsLabel = t('获得');
  const config = useMemo(() => ({
    ...bannerSpecs.round,
    texts: {
      [round + 'text_title']: roundLabel,
      [round + 'text_round_before']: number > 1 ? roundDigits(number - 1) : '',
      [round + 'text_round']: roundDigits(number),
      [funds + 'text_title']: watching ? sub : fundsLabel,
      [funds + 'group_sources/text_num']: gain ?? '—',
    },
    hide: [countdown, watching && (funds + 'group_sources'), (!gain || watching) && (funds + 'glow')],
    colors: {
      [round + 'text_title']: [.592, .592, .592], [round + 'text_round']: [.49, .49, .49],
      [round + 'text_round_before']: [.34, .34, .34], [funds + 'text_title']: [1, .737, .086],
      [funds + 'group_sources/text_num']: [1, .737, .086],
    },
  }), [number, gain, sub, watching, roundLabel, fundsLabel]);
  return html`<${InitialBannerScene} config=${config} label=${t('第 {r} 回合', { r: number })} onDone=${onDone} testId="round-popup" />`;
}

export function InitialUniteCard({ title, sub, onDone }) {
  const config = useMemo(() => ({ ...bannerSpecs.unite, texts: { 'container/panel_right/text_title': title } }), [title]);
  return html`<${InitialBannerScene} config=${config} label=${sub ? `${title} ${sub}` : title} onDone=${onDone} testId="phase-popup" />`;
}

export function InitialBattleResultCard({ kind, title, sub, loss, onDone }) {
  const lossLabel = t('生命值减少 −{n}', { n: '' }).trim().replace(/−$/, '').trim();
  const perfectLabel = t('完美作战!');
  const config = useMemo(() => {
    const spec = bannerSpecs[kind];
    const right = spec.group + '/panel_right/';
    const desc = right + 'mask_desc/text_desc';
    return {
      ...spec,
      hide: kind === 'plain' ? [right + 'mask_desc'] : [],
      texts: { [right + 'text_title']: title, [desc]: kind === 'loss' ? lossLabel : perfectLabel, [desc + '/text_blood']: loss },
      colors: kind === 'loss' ? { [desc]: [1, .275, .29], [desc + '/text_blood']: [1, .275, .29], [desc + '/blood_icon']: [1, .275, .29] }
        : { [desc]: [.247, .878, .784] },
    };
  }, [kind, title, loss, lossLabel, perfectLabel]);
  return html`<${InitialBannerScene} config=${config} label=${sub ? `${title} ${sub}` : title} onDone=${onDone} testId="battle-over-popup" />`;
}

export function InitialTurnCard({ onDone }) {
  const title = t('轮到你选');
  const config = useMemo(() => ({ ...bannerSpecs.draft, texts: { 'root_bottom/text': title } }), [title]);
  return html`<${InitialBannerScene} config=${config} label=${title} onDone=${onDone} testId="turn-popup" />`;
}

export function InitialDamageMark({ rank, label }) {
  const config = bannerSpecs['damage' + rank];
  return config ? html`<${InitialBannerScene} config=${config} label=${label} badge />` : null;
}

