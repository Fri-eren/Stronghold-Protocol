// 队友的策略(游玩记录 #2 item 2:「观战队友时看不到队友的策略详情」):game.js 仍然算出被观看玩家的
// scoutPid / scoutBandId / scoutBandOwner 并传给 EnemyDrawer;但本分支的「本局信息」已改为整屏参考页
// ui/battleInfo.js(ui/enemyDrawer.js 的 info 路由),它只读 matchInfoModel 的盟约/禁用干员,没有按玩家展示
// 策略的块,也没有「我的策略」/「XX 的策略」标签——EnemyDrawer 已不接收 bandId / bandOwner(见最终报告)。
// 详情卡照旧没有策略分区。本文件按本分支实际行为断言。
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

import { ownerBandId } from '../../public/js/ui/gameLogic.js';

describe('ownerBandId — the picked 策略 of a player', () => {
  const pub = { players: [
    { playerId: 'p1', name: '博士一', bandId: 'band_bldsk' },
    { playerId: 'p2', name: '博士二' }, // not picked yet (draft running)
  ] };
  test('the bandId of the owner, null for anyone without one or an unknown id', () => {
    assert.equal(ownerBandId(pub, 'p1'), 'band_bldsk');
    assert.equal(ownerBandId(pub, 'p2'), null);
    assert.equal(ownerBandId(pub, 'pX'), null);
    assert.equal(ownerBandId(null, 'p1'), null);
    assert.equal(ownerBandId({ players: [] }, 'p1'), null);
  });
});

describe('the drawer and the watched player\'s 策略 while scouting (this branch: game.js derives it, the 本局信息 page does not show it)', () => {
  test('game.js derives the scouted player and hands bandId / bandOwner to the drawer (source)', () => {
    const game = read('public/js/screens/game.js');
    assert.match(game, /const scoutPid = watchingOther && field\?\.prep && typeof field\.fieldId === 'string' && field\.fieldId\.startsWith\('n:'\) \? field\.fieldId\.slice\(2\) : null/);
    assert.match(game, /const scoutBandId = scoutPid \? ownerBandId\(pub, scoutPid\) : null/);
    assert.match(game, /bandId=\$\{scoutBandId\} bandOwner=\$\{scoutBandOwner\}/);
  });

  test('this branch\'s in-game 本局信息 is ui/battleInfo.js: it reads matchInfoModel and shows the match-wide 盟约/禁用干员, no per-player 策略 block; the detail card has no 策略 section', () => {
    const drawer = read('public/js/ui/enemyDrawer.js');
    const info = read('public/js/ui/battleInfo.js');
    // 本分支把「本局信息」的参考页搬到了 ui/battleInfo.js（整屏）：EnemyDrawer 的 info 路由直接渲染它。
    // EnemyDrawer 不再接收/使用 bandId、bandOwner —— game.js 仍把观战对象的策略传进来，但没有消费点（源注释与实现矛盾，见报告）。
    assert.match(drawer, /import \{ BattleInfo \} from '\.\/battleInfo\.js';/);
    assert.match(drawer, /if \(tab === 'info'\) return html`<\$\{BattleInfo\} pub=\$\{pub\} priv=\$\{priv\} onClose=\$\{onClose\} onChess=\$\{onChess\} \/>`;/);
    assert.match(drawer, /export function EnemyDrawer\(\{ tab, onTab, pub, priv, onClose, onEnemy, onChess \}\)/);
    assert.doesNotMatch(drawer, /bandId =|bandOwner =/, 'not destructured / used');
    // the overview reads the shared model; its blocks are the match\'s own 盟约 and banned operators — the branch has no per-player
    // 策略 block and therefore no 「我的策略」 / 「XX 的策略」 label (ui/matchInfo.js only exports the model + the unused upstream blocks).
    assert.match(info, /import \{ matchInfoModel, DiyBannedLine \} from '\.\/matchInfo\.js';/);
    assert.match(info, /const model = matchInfoModel\(pub, \{ bonds: gd\.list\('bonds'\), chess: gd\.chess,\n\s+mode: gd\.config\?\.modes\?\.\[pub\?\.modeId\], config: gd\.config, priv, diyData: \{ chess: data\.get\('chess'\), backups: gd\.backups \} \}\);/);
    assert.match(info, /model\.core\.map\(b => html`<\$\{BondBadge\}/);
    assert.match(info, /model\.banned/);
    assert.doesNotMatch(info, /bandId|bandOwner|的策略|我的策略/);
    const panel = read('public/js/ui/detailPanel.js');
    assert.doesNotMatch(panel, /key="band"/, 'no 策略 section on the detail card');
    assert.doesNotMatch(panel, /'band'/, "CHESS_SECTIONS has no 'band' block");
  });
});
