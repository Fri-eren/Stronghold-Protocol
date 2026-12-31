// Generate the local DIY additions for all versions from the supplied preparation tables.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOfficialUnitBuilders } from '../server/plugins/officialUnitBuilder.js';
import { diyTokenOwner } from '../shared/diy.js';
import { statusKey } from '../shared/standIn.js';
import { VERSIONS } from '../shared/versions.js';
import { contentHash } from './assets/manifest.mjs';
import { findLocalTokenModels, localSpineMeta, localTokenSpineGroup } from './assets/spine.mjs';
import { REGULATION_DIY_DATA, slotStatuses, updateRegulationDiyData } from './versions/regulation-diy.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const dataOnly = args.includes('--data-only');
const [prep = path.join(root, '../_diy-prep'), mirror = path.join(root, '../_unpack-80/mirror')] = args.filter(arg => arg !== '--data-only');
const read = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'));
const prepared = read(prep, 'raw_numbers').chars;
const tables = {
  charTable: read(mirror, 'character_table'), skillTable: read(mirror, 'skill_table'),
  rangeTable: read(mirror, 'range_table'), uniequip: read(mirror, 'uniequip_table'),
  battleEquip: read(mirror, 'battle_equip_table'), ac: {}, research: {}, potRank: 0,
};
const { buildUnitHead, buildUnitForm } = createOfficialUnitBuilders();
const allStatuses = VERSIONS.flatMap(({ dir }) => {
  const dataDir = path.join(root, 'data', dir);
  return slotStatuses(read(dataDir, 'chess'), read(dataDir, 'backups'));
});
const statuses = [...new Map(allStatuses.map(status => [statusKey(status), status])).values()];
const addition = { units: {}, operators: {}, tokens: {} };

for (const [id, entry] of Object.entries(prepared)) {
  const unit = {
    ...buildUnitHead(tables, id), tags: entry.tags,
    forms: Object.fromEntries(statuses.map(status => [statusKey(status), buildUnitForm(tables, id, status)])),
  };
  const preparedElite = entry.forms['E2-60-M3'];
  const elite = unit.forms[statusKey(preparedElite.status)];
  if (JSON.stringify(elite?.stats) !== JSON.stringify(preparedElite.stats)
      || JSON.stringify(elite?.modules) !== JSON.stringify(preparedElite.modules)) {
    throw new Error(`Prepared stats or modules differ from the supplied mirror: ${id}`);
  }
  const { nationId, groupId, teamId } = tables.charTable[id];
  const powers = [nationId, groupId, teamId].filter(Boolean);
  const alliance = nationId === 'victoria' ? 'victoriaShip' : 'emptyShip';
  addition.units[id] = unit;
  addition.operators[id] = {
    name: unit.name, rarity: unit.rarity, profession: unit.profession, subProfessionId: unit.subProfessionId,
    obtainable: true, powers, bonds: [alliance],
  };
}

const owner = 'char_4152_morphs';
const tokenId = 'token_10073_morphs_ghost';
const token = buildUnitHead(tables, tokenId);
const variants = Object.fromEntries(statuses.map(status => {
  const { stats, rangeGrid, trait, immunities } = buildUnitForm(tables, tokenId, { ...status, equipLevel: 0 });
  return [diyTokenOwner(owner, status), {
    phase: status.phase, level: status.level, stats, rangeGrid, trait, immunities,
    dmgType: 'arts', attackKind: 'melee', canHitFly: false, sources: ['talent'],
  }];
}));
addition.tokens[tokenId] = {
  tokenId, kind: 'summon', name: token.name, profession: 'TOKEN', position: 'MELEE',
  placeable: false, owners: Object.keys(variants), ...Object.values(variants)[0], variants,
  assets: { spine: tokenId, avatar: tokenId },
};
fs.writeFileSync(REGULATION_DIY_DATA, JSON.stringify(addition) + '\n');
await updateRegulationDiyData();
console.log(`Regulation DIY: ${Object.keys(prepared).length} operators, ${statuses.length} forms each across all versions`);

const dataDir = path.join(root, 'data');
if (!dataOnly && fs.existsSync(path.join(dataDir, 'local-assets.json'))) {
  const { chars, groups } = read(dataDir, 'local-assets');
  const art = Object.entries(chars ?? {}).filter(([id]) => Object.hasOwn(prepared, id));
  if (art.length) {
    const { version, hash: _hash, generator, stats, ...assets } = read(dataDir, 'assets');
    for (const [id, entry] of art) assets.chars[id] = entry;
    const feverMusic = groups?.['audio/bgm/fever'];
    if (feverMusic?.m_bat_avemujica_mid && feverMusic?.m_bat_avemujica_full) {
      assets.audio.bgm.fever = {
        instrumental: feverMusic.m_bat_avemujica_mid.path,
        vocal: feverMusic.m_bat_avemujica_full.path,
      };
    }
    const playerAssets = path.join(root, 'public/assets');
    const models = await findLocalTokenModels(playerAssets);
    if (models[tokenId]) {
      const { meta, problems } = await localSpineMeta(playerAssets, { [tokenId]: models[tokenId] });
      if (problems.length || !meta[tokenId]) throw new Error(`Invalid ${tokenId} model: ${problems.join('; ')}`);
      const spineFile = path.join(root, 'tools/assets/local-token-spines.json');
      const spineData = JSON.parse(fs.readFileSync(spineFile, 'utf8'));
      spineData.models[tokenId] = meta[tokenId];
      fs.writeFileSync(spineFile, JSON.stringify(spineData, null, 1) + '\n');
      assets.tokens[tokenId] = { ...assets.tokens[tokenId], spineLocal: { group: localTokenSpineGroup(tokenId), ...meta[tokenId] } };
    }
    for (const entry of Object.values(prepared)) {
      const form = entry.forms['E2-60-M3'];
      for (const skill of form.skills) {
        const image = groups?.['diy/skill']?.[`skill_icon_${skill.iconId}`]?.path;
        if (!image) continue;
        assets.skills[skill.iconId] = image;
        assets.skillsById[skill.skillId] = skill.iconId;
      }
      for (const mod of form.modules) {
        const image = groups?.['diy/module']?.[mod.icon]?.path;
        if (image) assets.modules[mod.icon] = image;
      }
    }
    const updated = { ...stats, chars: Object.keys(assets.chars).length,
      charsWithBack: Object.values(assets.chars).filter(entry => entry.spine?.back).length,
      tokens: Object.keys(assets.tokens).length, skills: Object.keys(assets.skills).length,
      modules: Object.keys(assets.modules).length };
    fs.writeFileSync(path.join(dataDir, 'assets.json'), JSON.stringify({ version, hash: contentHash(assets), generator, stats: updated, ...assets }, null, 2) + '\n');
  }
}
