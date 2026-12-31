// Restore the multiplayer mode omitted by the third-season import.
import fs from 'node:fs';
const dir = new URL('../data/versions/act3autochess-v3_1/', import.meta.url);
const read = name => JSON.parse(fs.readFileSync(new URL(name + '.json', dir), 'utf8'));
const save = (name, value) => fs.writeFileSync(new URL(name + '.json', dir), JSON.stringify(value, null, 2) + '\n');
const source = JSON.parse(fs.readFileSync(new URL('./versions/third-abyss.json', import.meta.url), 'utf8'));
const baseline = JSON.parse(fs.readFileSync(new URL('../data/config.json', import.meta.url), 'utf8')).modes.mode_multi_abyss;
const config = read('config'), bosses = read('bosses'), stages = read('stages'), waves = read('waves');
const id = 'mode_multi_abyss', hard = config.modes.mode_multi_hard;
const mode = structuredClone(hard);
Object.assign(mode, {
  modeId: id, difficulty: 'ABYSS', name: source.name, code: source.code,
  sortId: hard.sortId + 1, color: '#' + source.color, iconId: source.iconId,
  backgroundId: 'background_abyss', unlockText: source.unlockText,
  desc: baseline.desc, effectDescList: baseline.effectDescList,
  coef: source.coef, certificationRate: Math.round(source.coef * 100),
  bossHpScale: structuredClone(baseline.bossHpScale),
  // [ASSUMED] Preserve the engine's existing ABYSS trigger schedule until a typed third-season schedule is imported.
  enemyScale: structuredClone(baseline.enemyScale),
  enemyScaleSource: { schedule: '[ASSUMED] inherited engine ABYSS schedule; not a decoded third-season schedule' },
});
for (const row of source.rounds) {
  const round = mode.rounds[String(row.round)];
  if (!round) throw new Error(`Missing round ${row.round}`);
  round.prepTime = row.prepTime;
  round.prepTimeData = row.prepTime;
  if (!round.isBoss && !round.isHidden) {
    const key = row.levels[0].replace(/^level_/, '').toLowerCase();
    if (waves[key]) round.template = key;
  }
}
config.modes[id] = mode;
for (const boss of Object.values(bosses)) {
  const template = boss.templates?.mode_multi_hard;
  if (template) boss.templates[id] = structuredClone(template);
}
for (const stage of Object.values(stages)) {
  if (mode.stages.includes(stage.id) && Array.isArray(stage.modes) && !stage.modes.includes(id)) stage.modes.push(id);
}
for (const wave of Object.values(waves)) {
  if (!Array.isArray(wave.usedBy)) continue;
  for (const use of wave.usedBy.filter(u => u.modeId === 'mode_multi_hard')) {
    if (!wave.usedBy.some(u => u.modeId === id && u.round === use.round && u.bossId === use.bossId)) wave.usedBy.push({ ...use, modeId: id });
  }
}
save('config', config); save('bosses', bosses); save('stages', stages); save('waves', waves);
console.log('Restored third-season multiplayer ABYSS, rounds, stages and boss template registrations');
