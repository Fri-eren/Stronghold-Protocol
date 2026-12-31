import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getVersionData } from '../../server/data.js';
import { GarrisonBlock } from '../../public/js/ui/detailPanel.js';
import { richTextPlain } from '../../public/js/ui/richText.js';

const textOf = (garrison, progress) => richTextPlain(GarrisonBlock({ garrison, progress }).props.children[1].props.text);

for (const id of ['act3autochess@V3_1', 'act3autochess@V3_1_1']) {
  test(`${id}: trait descriptions resolve counters with and without match progress`, () => {
    const { garrisons } = getVersionData(id);
    const progress = { roundSpent: 7, roundGainedChess: 4, roundRefreshes: 0,
      garrisonUpgradeTriggers: { garrison_50_a: 3, garrison_74_a: 4 } };
    for (const garrison of Object.values(garrisons)) {
      assert.doesNotMatch(textOf(garrison, progress), /\{[^}]+\}/, garrison.garrisonId);
      assert.doesNotMatch(textOf(garrison, null), /\{[^}]+\}/, garrison.garrisonId);
    }
    assert.match(textOf(garrisons.garrison_121_a, progress), /已消耗7资金/);
    assert.match(textOf(garrisons.garrison_125_a, progress), /已获得4名/);
    assert.match(textOf(garrisons.garrison_91_a, progress), /已刷新0次/);
    assert.doesNotMatch(textOf(garrisons.garrison_91_a, null), /已刷新/);
    assert.match(textOf(garrisons.garrison_50_a, progress), /层数\+4（/);
    assert.match(textOf(garrisons.garrison_50_b, progress), /层数\+1（/);
    assert.match(textOf(garrisons.garrison_74_a, progress), /获得3次免费刷新/);
    assert.match(textOf(garrisons.garrison_74_a, null), /获得1–3次免费刷新/);
    assert.match(textOf(garrisons.garrison_50_a, null), /层数\+1–(?:8|12)（/);
  });
}
