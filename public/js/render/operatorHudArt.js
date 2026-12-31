import { makeCanvas } from './textures.js';

const SPRITES = '/assets/ui-share-20261112/theme-library/sprites/battle';
const equipmentBadges = new Map();

async function image(assets, name) {
  if (!assets?.image) return null;
  const themed = await assets.image(`${SPRITES}/${name}.png`);
  if (themed) return themed;
  const local = assets.localUrl?.('ui/battle', name);
  return local ? assets.image(local) : null;
}

export async function loadOperatorTier(assets, tier) {
  const art = await image(assets, `autochess_level_${tier}`);
  return art ? globalThis.PIXI.Texture.from(art) : null;
}

/** The compact strip uses white slots for ordinary items and gold for elite items. */
export function equipmentBadgeTexture(slots) {
  if (equipmentBadges.has(slots)) return equipmentBadges.get(slots);
  const canvas = makeCanvas(74, 22);
  const c = canvas.getContext('2d');
  c.scale(2, 2);
  c.fillStyle = '#101416';
  c.strokeStyle = '#7f8988';
  c.beginPath();
  c.roundRect(0.5, 0.5, 36, 10, 5);
  c.fill();
  c.stroke();
  for (let i = 0; i < 2; i++) {
    c.fillStyle = slots[i] === 'g' ? '#ffdb70' : slots[i] === 'n' ? '#f3f7f6' : '#424b4c';
    c.beginPath();
    c.roundRect(4 + 15 * i, 3, 14, 5, 2.5);
    c.fill();
  }
  const texture = globalThis.PIXI.Texture.from(canvas);
  equipmentBadges.set(slots, texture);
  return texture;
}
