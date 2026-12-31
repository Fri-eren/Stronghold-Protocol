// Restore the reusable DIY forms omitted by the third-season import; bind them to this season's roster and factions.
import fs from 'node:fs';
const read = p => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const base = read('../data/backups.json'), baseChess = read('../data/chess.json'), baseBonds = read('../data/bonds.json');
const dir = '../data/versions/act3autochess-v3_1/';
const backup = read(dir + 'backups.json'), chess = read(dir + 'chess.json'), bonds = read(dir + 'bonds.json');
const presets = new Set(Object.values(chess).filter(c => c.visible && !c.isDiy).map(c => c.charId));
const diy = structuredClone(base.diy);
diy.ownedPool = diy.ownedPool.filter(id => !presets.has(id));
const core = Object.values(bonds).filter(b => b.isCore);
const extraPowers = { ursusShip: ['ursus'], iberiaShip: ['iberia'], lethaniaShip: ['leithanien'] };
for (const op of Object.values(diy.operators)) {
  const hit = core.filter(b => (extraPowers[b.bondId] || baseBonds[b.bondId]?.powerIdList || []).some(p => op.powers?.includes(p))).map(b => b.bondId);
  op.bonds = hit.length ? hit : ['emptyShip'];
}
const needed = new Set([...diy.ownedPool, ...Object.values(diy.prototypes).flat()]);
for (const id of needed) {
  const inherited = structuredClone(base.units[id]);
  if (!inherited) throw new Error(`Missing DIY body: ${id}`);
  const current = backup.units[id];
  const forms = { ...inherited.forms };
  for (const [key, form] of Object.entries(current?.forms || {})) {
    // The imported stand-in placeholders have no skills; they must not erase a playable DIY body.
    if (form.skills?.length || !forms[key]) forms[key] = form;
  }
  backup.units[id] = current ? { ...inherited, ...current, forms } : inherited;
}
backup.tokens = { ...base.tokens, ...backup.tokens };
backup.diy = diy;
for (const id of Object.keys(diy.slots)) for (const form of [id, diy.slots[id].goldenId]) {
  if (!chess[form] || !baseChess[form]) throw new Error(`Missing DIY slot: ${form}`);
  const current = chess[form];
  chess[form] = { ...structuredClone(baseChess[form]), ...current, price: baseChess[form].price, sellPrice: baseChess[form].sellPrice,
    upgradeNum: baseChess[form].upgradeNum, upgradeChessId: baseChess[form].upgradeChessId };
}
for (const [name, value] of [['backups', backup], ['chess', chess]]) fs.writeFileSync(new URL(dir + name + '.json', import.meta.url), JSON.stringify(value, null, 2) + '\n');
console.log(`Third-season DIY: ${diy.ownedPool.length} owned candidates, four active slots, ${needed.size} bodies`);
