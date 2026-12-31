// Apply the original web skill records to the V3_1_1 frozen roster before saving its snapshot.
import { readFileSync, writeFileSync } from 'node:fs';

const profiles = {
  skchr_caledo_1: {
    name: '战地修整', desc: '恢复自身已损失生命值的20%，防御力提升30%，持续6秒。',
    duration: 6, rule: 'SP_FULL', bb: { heal_missing_pct: 0.2, armor_bonus: 0.3 },
  },
  skchr_caledo_2: {
    name: '邻阵庇护', desc: '使自身及相邻八格的友方干员获得20%庇护，持续8秒。同类庇护只取最高值。',
    duration: 0, rule: 'SP_FULL', bb: { guard_ratio: 0.2, guard_time: 8 },
  },
  skchr_bdhkgt_1: {
    name: '弱点校射', desc: '对攻击范围内当前生命值最低的敌人造成相当于攻击力140%的物理伤害。',
    duration: 0, rule: 'DEFAULT', bb: { shot_ratio: 1.4 },
  },
  skchr_bdhkgt_2: {
    name: '交叉压制', desc: '使攻击范围内至多3名敌人的攻击速度降低25，持续6秒。重复施加刷新时间。',
    duration: 0, rule: 'DEFAULT', bb: { suppress_targets: 3, suppress_aspd: 25, suppress_time: 6 },
  },
};

const roster = new URL('../../data/versions/act3autochess-v3_1_1/chess.json', import.meta.url);
const chess = JSON.parse(readFileSync(roster, 'utf8'));
const counts = new Map(Object.keys(profiles).map(id => [id, 0]));
for (const rec of Object.values(chess)) {
  const active = profiles[rec.skill?.skillId];
  if (!active) continue;
  rec.skills = rec.skills.map(skill => {
    const web = profiles[skill.skillId];
    if (!web) return skill;
    counts.set(skill.skillId, counts.get(skill.skillId) + 1);
    const { name, desc, duration, rule, bb } = web;
    return { ...skill, name, desc, descRaw: desc, duration, bb, bbStr: {},
      trigger: { rule, rawRule: rule, customRangeGrid: null } };
  });
  rec.skill = rec.skills.find(skill => skill.skillId === rec.skill.skillId);
}
for (const [id, count] of counts) {
  if (count !== 2) throw new Error(id + ': expected normal and elite skill records');
}
writeFileSync(roster, JSON.stringify(chess, null, 2) + '\n');
