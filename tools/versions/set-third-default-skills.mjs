import { readFileSync, writeFileSync } from 'node:fs';
import { VERSIONS } from '../../shared/versions.js';
import { loadProfile } from './profiles.mjs';
import { readManifest, saveSnapshot, verifySnapshot } from './snapshot.mjs';

function setRosterDefaults(chess, tokens) {
  const counts = { checked: 0, skillChanges: 0, flagCorrections: 0 };
  for (const rec of Object.values(chess)) {
    if (!rec.skills?.length || rec.isDiy) continue;
    const selected = rec.skills.reduce((best, skill) => skill.index > best.index ? skill : best);
    const previous = rec.skill.index;
    counts.checked++;
    if (selected.index === previous) {
      if (rec.skills.every(skill => skill.isDefault === (skill.index === previous))) continue;
      counts.flagCorrections++;
    } else {
      counts.skillChanges++;
    }
    for (const skill of rec.skills) skill.isDefault = skill === selected;
    const { isDefault, ...fields } = selected;
    rec.skill = Object.hasOwn(rec.skill, 'isDefault') ? { ...fields, isDefault } : fields;
    if (rec.assets && selected.iconId) rec.assets.skillIcon = selected.iconId;

    // Summon variants store the default skill at the top level and the other skills in bySkill.
    for (const tokenId of rec.tokens ?? []) {
      const variant = tokens[tokenId]?.variants?.[rec.chessId];
      const next = variant?.bySkill?.[selected.index];
      if (!next) continue;
      const { skill, count, sources } = variant;
      variant.bySkill[previous] = { skill, count, sources };
      delete variant.bySkill[selected.index];
      Object.assign(variant, next);
    }
  }
  return counts;
}

export async function setThirdDefaultSkills() {
  const results = {};
  for (const entry of VERSIONS.filter(version => version.season === 'act3autochess')) {
    const { profile } = await loadProfile(entry.id);
    const snapshot = verifySnapshot(profile);
    if (!snapshot.ok) throw new Error(`${entry.id}: ${snapshot.problems.join('; ')}`);
    const dir = new URL(`../../data/${entry.dir}`, import.meta.url);
    const files = ['chess.json', 'tokens.json'].map(name => new URL(name, dir));
    const [chess, tokens] = files.map(file => JSON.parse(readFileSync(file, 'utf8')));
    const counts = setRosterDefaults(chess, tokens);
    if (counts.skillChanges || counts.flagCorrections) {
      const { doc } = readManifest(profile);
      for (const [i, data] of [chess, tokens].entries()) {
        writeFileSync(files[i], JSON.stringify(data, null, 2) + '\n');
      }
      saveSnapshot(profile, { tools: doc.tools });
    }
    results[entry.id] = counts;
  }
  return results;
}
