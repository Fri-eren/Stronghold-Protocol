// tools/check-version-references.mjs — the reference gaps one official version's data still has (shared/plugins/validate.js).
//
// The mirror-built versions satisfy every reference check, so test/data-versions.test.js asserts an empty list for them.
// A frozen build (tools/versions/profiles.mjs `build: { kind: 'frozen' }`) is a saved decode of the local client plus the
// user-supplied data: the third season's roster was rebuilt from charShopChessDatas and its 13 stand-in bodies, so a
// number of operators have no stand-in form at their status yet (and two records lack a default skill or name a talent
// token). Those gaps are data work in progress, not a build regression — they are listed per version and the test fails
// when the list changes, so a new broken reference is visible and a fixed one must be removed here.
//
//   node tools/check-version-references.mjs                 all frozen versions: print, exit 1 when a list is stale
//   node tools/check-version-references.mjs <id>            one version
//   node tools/check-version-references.mjs <id> --write    rewrite tools/versions/<slug>/reference-gaps.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getVersionData } from '../server/data.js';
import { validateReferences } from '../shared/plugins/validate.js';
import { DEFAULT_VERSION, VERSIONS, versionSlug } from '../shared/versions.js';
import { loadProfile } from './versions/profiles.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const quiet = { info() {}, warn() {}, error() {}, debug() {} };

/** Every reference error of a version's data, sorted (message order is a data-order detail, not part of the gap list). */
export function referenceGaps(id = DEFAULT_VERSION) {
  const data = getVersionData(id, { log: quiet });
  return validateReferences(data).map(String).sort();
}

/** The committed gap list of a version (tools/versions/<slug>/reference-gaps.json), or null when it has none. */
export function committedGaps(id) {
  const entry = VERSIONS.find((v) => v.id === id);
  if (!entry) return null;
  const file = path.join(ROOT, 'tools/versions', versionSlug(entry), 'reference-gaps.json');
  if (!fs.existsSync(file)) return null;
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { file, doc, errors: Array.isArray(doc.errors) ? doc.errors.map(String).sort() : [] };
}

async function main() {
  const args = process.argv.slice(2);
  const write = args.includes('--write');
  const only = args.find((a) => !a.startsWith('--')) ?? null;
  // a frozen build is the only kind expected to carry gaps; the default and mirror builds must be clean
  const ids = only ? [only] : (await Promise.all(VERSIONS.map(async (v) => {
    const { profile } = await loadProfile(v.id);
    return profile.build?.kind === 'frozen' ? v.id : null;
  }))).filter(Boolean);
  let stale = 0;
  for (const id of ids) {
    const entry = VERSIONS.find((v) => v.id === id);
    if (!entry) throw new Error(`unknown version ${JSON.stringify(id)}`);
    const errors = referenceGaps(id);
    const old = committedGaps(id);
    if (write) {
      const file = path.join(ROOT, 'tools/versions', versionSlug(entry), 'reference-gaps.json');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const doc = {
        version: id,
        checked: new Date().toISOString().slice(0, 10),
        note: 'Data work in progress, listed so a new broken reference fails test/data-versions.test.js. Fix the data, '
          + 'then re-run: node tools/check-version-references.mjs ' + id + ' --write',
        errors,
      };
      fs.writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
      console.log(`${id}: wrote ${errors.length} reference gap(s) to ${path.relative(ROOT, file)}`);
      continue;
    }
    const same = old ? JSON.stringify(old.errors) === JSON.stringify(errors) : errors.length === 0;
    if (!same) {
      stale++;
      console.log(`${id}: reference gaps changed (${old ? old.errors.length : 0} committed, ${errors.length} now)`);
      const added = errors.filter((e) => !(old?.errors ?? []).includes(e));
      const fixed = (old?.errors ?? []).filter((e) => !errors.includes(e));
      for (const e of added.slice(0, 20)) console.log('  + ' + e);
      for (const e of fixed.slice(0, 20)) console.log('  - ' + e);
    } else {
      console.log(`${id}: ${errors.length} known reference gap(s), unchanged`);
    }
  }
  if (stale) {
    console.error('reference gaps changed: fix the data, or re-run with --write after reviewing the difference');
    process.exitCode = 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) await main();
