import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { VERSIONS } from '../../shared/versions.js';
import { diyTokenOwner } from '../../shared/diy.js';
import { statusKey } from '../../shared/standIn.js';
import { loadProfile } from './profiles.mjs';
import { saveSnapshot, verifySnapshot } from './snapshot.mjs';

export const REGULATION_DIY_DATA = new URL('./regulation-diy.json', import.meta.url);

export function slotStatuses(chess, backups) {
  return [...new Map(Object.entries(backups.diy.slots).flatMap(([id, slot]) =>
    [chess[id].status, chess[slot.goldenId].status].map(status => [statusKey(status), status]))).values()];
}

export function applyRegulationDiy({ chess, backups, bonds }, addition = JSON.parse(readFileSync(REGULATION_DIY_DATA, 'utf8'))) {
  const statuses = slotStatuses(chess, backups);
  const chars = Object.values(addition.units);
  const fixed = new Set(Object.values(chess).filter(rec => !rec.isDiy).map(rec => rec.charId));
  const added = new Set();
  for (const unit of chars) {
    const id = unit.charId;
    if (fixed.has(id)) continue;
    const entry = addition.operators[id];
    const forms = Object.fromEntries(statuses.map(status => {
      const key = statusKey(status);
      if (!unit.forms[key]) throw new Error(`Missing DIY form ${id}@${key}`);
      return [key, unit.forms[key]];
    }));
    for (const bond of entry.bonds) if (!bonds[bond]) throw new Error(`Missing DIY alliance ${bond} for ${id}`);
    const old = backups.units[id];
    backups.units[id] = { ...old, ...unit, forms: { ...old?.forms, ...forms } };
    backups.diy.operators[id] = entry;
    if (!backups.diy.ownedPool.includes(id)) backups.diy.ownedPool.push(id);
    added.add(id);
  }
  backups.diy.excluded = backups.diy.excluded.filter(id => !added.has(id));
  for (const token of Object.values(addition.tokens)) {
    const owners = statuses.flatMap(status => [...added].map(id => diyTokenOwner(id, status)))
      .filter(owner => Object.hasOwn(token.variants, owner));
    if (!owners.length) continue;
    const old = backups.tokens[token.tokenId];
    const newVariants = Object.fromEntries(owners.map(owner => [owner, token.variants[owner]]));
    const variants = { ...old?.variants, ...newVariants };
    backups.tokens[token.tokenId] = { ...old, ...token, owners: Object.keys(variants), variants };
  }
}

export async function updateRegulationDiyData() {
  const addition = JSON.parse(readFileSync(REGULATION_DIY_DATA, 'utf8'));
  for (const entry of VERSIONS) {
    const { profile } = await loadProfile(entry.id);
    const snapshot = profile.build?.kind === 'frozen' ? verifySnapshot(profile) : null;
    const unrelated = snapshot?.problems.filter(message => !message.startsWith('backups.json:')) ?? [];
    if (unrelated.length) throw new Error(`${entry.id}: ${unrelated.join('; ')}`);
    const dir = new URL(`../../data/${entry.dir}`, import.meta.url);
    const read = name => JSON.parse(readFileSync(new URL(`${name}.json`, dir), 'utf8'));
    const backups = read('backups');
    const previous = structuredClone(backups);
    applyRegulationDiy({ backups, chess: read('chess'), bonds: read('bonds') }, addition);
    const changed = !isDeepStrictEqual(backups, previous);
    if (changed) {
      const file = new URL('backups.json', dir);
      const temp = new URL(`backups.json.tmp-${process.pid}`, dir);
      const formatted = readFileSync(file, 'utf8').startsWith('{\n');
      writeFileSync(temp, formatted ? JSON.stringify(backups, null, 2) + '\n' : JSON.stringify(backups));
      renameSync(temp, file);
    }
    if (snapshot && (changed || !snapshot.ok)) saveSnapshot(profile, { tools: snapshot.manifest.tools });
    if (changed || snapshot?.ok === false) console.log(`${entry.id}: updated DIY operator pool`);
  }
}
