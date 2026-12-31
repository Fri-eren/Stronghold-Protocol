import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { createOfficialUnitBuilders } from '../../server/plugins/officialUnitBuilder.js';
import { composeStats, composeTalents } from '../../shared/loadoutRecord.js';
import { FULL_RANK } from '../../shared/potential.js';
import { statusKey } from '../../shared/standIn.js';
import { VERSIONS } from '../../shared/versions.js';
import { loadProfile } from './profiles.mjs';
import { saveSnapshot, verifySnapshot } from './snapshot.mjs';

const source = new URL('./operator-modules.json', import.meta.url);
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const dataFile = (entry, name) => new URL(`../../data/${entry.dir}${name}.json`, import.meta.url);
const tokenFields = ({ stats, immunities, trait, talents }) => ({ stats, immunities, trait, talents });

function write(file, data, formatted) {
  const temp = new URL(`${file.href}.tmp-${process.pid}`);
  writeFileSync(temp, formatted ? JSON.stringify(data, null, 2) + '\n' : JSON.stringify(data));
  renameSync(temp, file);
}

function* forms({ chess, backups }) {
  for (const record of Object.values(chess)) {
    if (record.isGolden && !record.isDiy && record.status?.equipLevel > 0) {
      yield { record, charId: record.charId, chess: true };
    }
  }
  for (const [charId, unit] of Object.entries(backups.units)) {
    for (const record of Object.values(unit.forms)) {
      if (record.status?.equipLevel > 0) yield { record, charId, unit, owner: `${charId}@${statusKey(record.status)}` };
    }
  }
}

// Pin the selectable additions to the client revision used to audit the shipped rosters.
// The old season builders still read their historical tables for existing records and defaults.
export function generateOperatorModules(excelDir, clientUniequipFile, tokenVariant) {
  const load = name => read(new URL(`${name}_table.json`, excelDir));
  const charTable = load('character');
  const skillTable = load('skill');
  const rangeTable = load('range');
  const uniequip = load('uniequip');
  const battleEquip = load('battle_equip');
  const client = readFileSync(clientUniequipFile);
  const { buildUnitForm, splitModuleParts } = createOfficialUnitBuilders();
  const ctx = { charTable, skillTable, rangeTable, uniequip, battleEquip, ac: {}, research: {} };
  const addition = read(source);
  for (const entry of VERSIONS) {
    const files = { chess: read(dataFile(entry, 'chess')), backups: read(dataFile(entry, 'backups')) };
    for (const { record, charId } of forms(files)) {
      if (!charTable[charId]) continue;
      const key = statusKey(record.status);
      const status = record.status;
      const existing = new Set((record.modules || []).map(mod => mod.uniEquipId));
      const targets = (uniequip.charEquip[charId] || []).filter(id =>
        uniequip.equipDict[id]?.type !== 'INITIAL' &&
        battleEquip[id]?.phases?.some(phase => phase.equipLevel === status.equipLevel) &&
        client.includes(Buffer.from(id + '\0')) && (!existing.has(id) || addition[charId]?.[key]?.[id]));
      if (!targets.length) continue;
      const ranks = Array.from({ length: FULL_RANK + 1 }, (_, potRank) =>
        buildUnitForm({ ...ctx, potRank }, charId, status,
          { chessId: record.baseId || null, skillIndex: record.skill?.index ?? null }).modules);
      const modules = (addition[charId] ||= {})[key] ||= {};
      for (const id of targets) {
        const values = ranks.map(options => options.find(mod => mod.uniEquipId === id));
        const module = values[FULL_RANK];
        if (values.some(value => !value)) throw new Error(`Missing ${charId} module ${id} at ${key}`);
        const lowerRanks = {};
        for (let rank = FULL_RANK - 1; rank >= 0; rank--) {
          if (!isDeepStrictEqual(values[rank], values[rank + 1])) lowerRanks[rank] = values[rank];
        }
        const option = modules[id] ||= Object.keys(lowerRanks).length ? { module, lowerRanks } : { module };
        const modulePhase = battleEquip[id].phases.find(phase => phase.equipLevel === status.equipLevel);
        const moduleTokenParts = splitModuleParts(modulePhase).token;
        for (const tokenId of record.tokens || []) {
          if (!charTable[tokenId] || option.tokens?.[tokenId]) continue;
          if (!moduleTokenParts.length && !modulePhase.tokenAttributeBlackboard?.[tokenId]?.length) continue;
          const tokens = ranks.map((_, potRank) => tokenFields(tokenVariant(ctx, tokenId, charTable[tokenId], {
            ...status, modulePhase, moduleTokenParts, potRank, skillIndex: 0, label: `${id}:${tokenId}`,
          })));
          const base = tokens[FULL_RANK];
          const lower = {};
          for (let rank = FULL_RANK - 1; rank >= 0; rank--) {
            if (!isDeepStrictEqual(tokens[rank], tokens[rank + 1])) lower[rank] = tokens[rank];
          }
          (option.tokens ||= {})[tokenId] = Object.keys(lower).length ? { base, lower } : { base };
        }
      }
    }
  }
  write(source, addition, true);
}

export function applyOperatorModules(files, addition = read(source)) {
  const count = { chess: 0, backups: 0, tokens: 0 };
  for (const { record, charId, unit, chess, owner } of forms(files)) {
    for (const { module, lowerRanks, tokens } of Object.values(addition[charId]?.[statusKey(record.status)] || {})) {
      const id = module.uniEquipId;
      const existed = record.modules?.some(option => option.uniEquipId === id);
      const options = record.modules ||= [];
      const index = options.length;
      const isDefault = chess && (record.module?.id ?? record.uniEquipId) === id;
      if (!existed) {
        options.push(chess ? { ...module, isDefault } : module);
        if (unit) (unit.moduleNames ||= {})[id] = { name: module.name, typeName: module.typeName };
        for (const [rank, option] of Object.entries(lowerRanks || {})) {
          const step = ((record.potDown ||= {})[rank] ||= {});
          step[`modules.${index}`] = chess ? { ...option, isDefault } : option;
        }
        count[chess ? 'chess' : 'backups']++;
      }
      if (isDefault && !record.module?.active) {
        record.statsBase ??= record.stats;
        record.traitBase ??= record.trait;
        record.talentsBase ??= record.talents || [];
        record.stats = composeStats(record.statsBase, module.attr);
        record.trait = module.traitOverride || record.traitBase;
        record.talents = composeTalents(record.talentsBase, module.talentChanges);
        record.module = { id, name: module.name, type: module.typeName, level: module.level, active: true };
      }
      if (isDefault) continue;
      for (const tokenId of record.tokens || []) {
        const table = chess ? files.tokens : files.backups.tokens;
        const variant = table?.[tokenId]?.variants?.[chess ? record.chessId : owner];
        if (!variant || variant.byModule?.[id]) continue;
        const variants = variant.byModule ||= {};
        const unmodified = variants.none || tokenFields(variant);
        const data = tokens?.[tokenId];
        variants[id] = data?.base || unmodified;
        if (variants.none) {
          // Match the main builder's order: alternate modules, then the unequipped state.
          delete variants.none;
          variants.none = unmodified;
        }
        for (const [rank, value] of Object.entries(data?.lower || {})) {
          const step = ((variant.potDown ||= {})[rank] ||= {});
          step[`byModule.${id}`] = value;
        }
        count[chess ? 'tokens' : 'backups']++;
      }
    }
  }
  return count;
}

export async function updateOperatorModules() {
  const addition = read(source);
  for (const entry of VERSIONS) {
    const { profile } = await loadProfile(entry.id);
    const snapshot = profile.build?.kind === 'frozen' ? verifySnapshot(profile) : null;
    const unrelated = snapshot?.problems.filter(message => !/^(chess|backups|tokens)\.json:/.test(message)) || [];
    if (unrelated.length) throw new Error(`${entry.id}: ${unrelated.join(', ')}`);
    const names = ['chess', 'backups', 'tokens'];
    const files = Object.fromEntries(names.map(name => [name, read(dataFile(entry, name))]));
    const count = applyOperatorModules(files, addition);
    for (const name of names) {
      if (!count[name]) continue;
      const file = dataFile(entry, name);
      write(file, files[name], readFileSync(file, 'utf8').startsWith('{\n'));
    }
    if (snapshot && (names.some(name => count[name]) || !snapshot.ok)) {
      saveSnapshot(profile, { tools: snapshot.manifest.tools, note: snapshot.manifest.note });
    }
    console.log(entry.id, count);
  }
}
