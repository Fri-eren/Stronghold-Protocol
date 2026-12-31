export const stagePhase = kind => kind === 'unite' ? 'unite' : ['boss', 'hidden', 'bossPrep', 'bossPen'].includes(kind) ? 'boss' : 'normal';

/**
 * Keep the simulation and renderer on the same authored map variant.
 *
 * A stage record may author one battlefield per phase: `rowsByKind` / `sceneByKind` hold the rows and scene of the
 * 普通 / 联防 / 首领 arenas. The third season also authors one scene-device and map-character set per arena (the client's
 * three level prefabs are separate arenas whose fields overlap — the 联防 rect spans the ordinary rect's rows): a battle
 * loads only its own arena's `devicesByKind` / `mapCharsByKind` entries, never another arena's. A record without the
 * by-kind fields (every other season) is returned unchanged, so nothing outside the third season moves.
 *
 * `stage` must be the stage data record (data/stages.json entry) — the object `normalizeStage` turns into the sim-ready
 * stage. A normalized stage cannot switch its device records (they were normalized from the record's `devices`), so its
 * own arena stays as normalized; every call site passes the data record.
 */
export function stageForKind(stage, kind) {
  if (!stage) return stage;
  const source = stage.raw || stage;
  const phase = stagePhase(kind);
  const rows = source.rowsByKind?.[phase];
  const devices = stage._norm ? null : source.devicesByKind?.[phase];
  const mapChars = stage._norm ? null : source.mapCharsByKind?.[phase];
  if (!rows && !devices && !mapChars) return stage;
  const out = { ...stage };
  if (rows) {
    out.rows = rows;
    out.sceneId = source.sceneByKind?.[phase];
    out.mapVariant = phase;
  }
  if (devices) out.devices = devices;
  if (mapChars) out.mapChars = mapChars;
  return out;
}
