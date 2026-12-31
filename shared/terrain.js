// Tile identities are stable across seasons; row glyphs are not.
export const TERRAIN_BY_TILEKEY = Object.freeze({
  tile_mire: 'mire', tile_smog: 'smog', tile_deepsea: 'deepsea', tile_deepwater: 'deepsea',
  tile_infection: 'infection', tile_speedup: 'speedup', tile_duel_grassland: 'grassland',
});

/** Stage parameters override the tile's official blackboard. */
export function terrainBlackboard(stage, key) {
  const legend = stage?.tiles ?? stage?.legend ?? {};
  const tile = Object.values(legend).find((t) => TERRAIN_BY_TILEKEY[t?.tileKey ?? t?.key] === key);
  return { ...tile?.bb, ...stage?.special?.[key]?.bb };
}
