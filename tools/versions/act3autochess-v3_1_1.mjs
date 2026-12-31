// Frozen build of 第三期下「卫戍协议：规程」, imported from the supplied V3_1_1 update package.
// See data/versions/act3autochess-v3_1_1/README.md for the source and coverage.
export default Object.freeze({
  id: 'act3autochess@V3_1_1',
  season: 'act3autochess',
  pins: null,
  build: Object.freeze({ kind: 'frozen', snapshot: 'tools/versions/snapshots/act3autochess-v3_1_1/' }),
  adapters: Object.freeze([]),
  research: null,
  tables: Object.freeze({ stock: null, shopDraft: null, tacticDraft: null, bountyDrafts: null }),
  config: Object.freeze({
    hiddenCore: Object.freeze({ single: 350, multi: 1200 }),
    rules: Object.freeze({ bondDraw: 'regulation' }),
  }),
  expect: Object.freeze({ bonds: 26, bands: 61, visibleNonDiy: 142, triggerDeviations: 'official', abyssModes: true, maxBytes: 12 * 1024 * 1024 }),
});
