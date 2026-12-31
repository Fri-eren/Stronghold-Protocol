const motion = (name, options = {}) => ({ name, ...options });
const result = (kind, group, loop) => ({
  scene: 'round_result', group, duration: 3015, motion: [
    motion('round_result_dialog_' + kind),
    ...(loop ? [motion('round_result_dialog_' + kind + '_emoji_loop', { loop: true })] : []),
  ],
});
const damage = rank => ({
  scene: 'panel_boss_damage', group: 'boss_damage_rank_' + rank, duration: 3618,
  motion: [motion('autochess_player_damage_rank_' + rank, { endAt: 3.618 })],
});

export const bannerSpecs = {
  round: {
    scene: 'round_start', group: 'container', duration: 2211,
    motion: [motion('round_start_dialog_in'), motion('round_start_dialog_emoji_loop', { loop: true }),
      motion('round_start_dialog_out', { delay: 1878 })],
    tint: ['container/panel_sources/glow'],
  },
  unite: {
    scene: 'help_battle', group: 'container', duration: 3015,
    motion: [motion('help_battle_dialog'), motion('help_battle_dialog_emoji_loop', { loop: true })],
  },
  perfect: result('perfect', 'panel_perfect', true),
  loss: result('miss', 'panel_miss', true),
  plain: result('done', 'panel_perfect', false),
  draft: {
    scene: 'effect_choose_self_select', duration: 1474, motion: [motion('panel_your_turn_show')],
    tint: ['root_plus/1', 'root_plus/2', 'root_plus/3', 'root_plus/4'],
  },
  damage1: damage(1), damage2: damage(2), damage3: damage(3),
};
