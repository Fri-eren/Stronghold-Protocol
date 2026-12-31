// tools/versions/act3autochess-v3_1.mjs — build profile of 第三期上「卫戍协议：规程」 (act3autochess V3_1; shared/versions.js,
// docs/DATA.md "Official versions (M0)", DESIGN §35.22–§35.23). The third season has no mirror build: Kengxxiao/
// ArknightsGameData carries no V3_1 autochess tables, and this version's data is decoded from the local client's
// FlatBuffers (activity_table071163, level_*.bin) together with the user-supplied 干员数据, then curated by the
// import / repair tools under tools/. Its build is therefore 'frozen' (tools/versions/snapshots/<slug>/): the 16 files a
// build writes are saved byte for byte with their SHA-256, and
//   node tools/build-data.mjs --version act3autochess@V3_1 --offline
// reproduces them; tools/versions/snapshot.mjs save|verify|restore maintains the save (docs/DATA.md "Frozen builds").
//
//   build     frozen snapshot (tools/versions/profiles.mjs); the inputs the snapshot was saved from — the client
//             activity table, its act3autochess level files and 干员数据/*.json — are hashed in its manifest, so a later
//             client update is told apart from an accidental edit
//   config    hiddenCore 350 / 1200 and rules { bondDraw: 'regulation' }: the third season runs the 下半 rules
//             (untimed solo, bench equipment, the shared boss) and the 规程 opening bond draw (two core groups to
//             choose from in solo, half greyed in 险境以上, 标准 grey none), the same shape as SharpHold-Protocol 0.4.0
//   expect    the counts validateAll checks: 26 bonds, 61 bands, 141 visible normal operators. No TAKE_DAMAGE trigger
//             deviation is present in this season's kit data ('none'). The season does offer 终极 (mode_multi_abyss), so
//             the "no 终极 before V2_2" rule of the mirror versions does not apply (abyssModes).
export default Object.freeze({
  id: 'act3autochess@V3_1',
  season: 'act3autochess',
  pins: null,
  build: Object.freeze({ kind: 'frozen', snapshot: 'tools/versions/snapshots/act3autochess-v3_1/' }),
  adapters: Object.freeze([]),
  research: null,
  tables: Object.freeze({ stock: null, shopDraft: null, tacticDraft: null, bountyDrafts: null }),
  config: Object.freeze({
    hiddenCore: Object.freeze({ single: 350, multi: 1200 }),
    rules: Object.freeze({ bondDraw: 'regulation' }),
  }),
  // 9.4 MB: the raw client decode keeps every operator's full 自动补位 data (backups.json 2.9 MB) and the season's
  // 310 chess records — above the mirror builds' 6 MB guard, which build-data applies to its own output only
  expect: Object.freeze({ bonds: 26, bands: 61, visibleNonDiy: 141, triggerDeviations: 'official', abyssModes: true, maxBytes: 12 * 1024 * 1024 }),
});
