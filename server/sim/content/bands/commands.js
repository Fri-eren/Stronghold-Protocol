import { addShieldLayer, reviveNow } from '../items/battle.js';

// Prepared command effects travel in PlayerBattleInput, so authoritative, replay and browser simulations agree.
export function installCommands(battle) {
  for (const ps of battle.players) {
    const effects = (ps.playerEffects || []).filter(e => e.key === 'command');
    for (const effect of effects) {
      const d = effect.data || {};
      const target = ps.units.find(u => u.uid === d.uid && u.kind === 'op');
      if (d.kind === 'revive' && target && battle.kind !== 'unite') {
        battle.on('battleStart', () => {
          battle.retreat(target, { reason: 'killed' });
          battle.redeploy(target, { free: true });
          let left = 2;
          battle.on('death', c => {
            if (c.unit === target && left > 0 && reviveNow(battle, c, 'command')) left--;
          }, { priority: 14 });
        });
      }
      if (d.kind === 'shield' && target) {
        // 药枚实验-1级 = 20 %; from round 7 the official 药枚实验-2级 text says 35 % (the blackboard carries no number, so the
        // two values are [ASSUMED] constants read off the official descriptions).
        const probability = d.round >= 7 ? .35 : .2;
        battle.on('attack', c => {
          if (c.attacker === target && target.alive && battle.rng() < probability) addShieldLayer(battle, target, effect.id, 1);
        });
      }
      if (d.kind === 'substitute' && target && d.reserveInput && battle.kind !== 'unite') {
        let used = false;
        battle.on('damaged', c => {
          if (used || c.target !== target || !(c.amount > 0)) return;
          used = true;
          const row = target.tileR, col = target.tileC;
          if (target.alive) battle.retreat(target, { reason: 'killed' });
          const substitute = ps.units.find(u => u.uid === d.reserve && u.commandReserve);
          if (substitute) {
            substitute.deferDeploy = false;
            // This command replaces the knocked-out body's tile, while retaining its normal redeploy timer.
            const removed = target.removed;
            target.removed = true;
            try { battle._deploy(substitute, { tile: [row, col] }); }
            finally { target.removed = removed; }
          }
        });
      }
      if (d.kind === 'fear' && battle.kind !== 'unite') {
        const [row, col] = battle.mapTile(ps, d.row, d.col);
        let used = false;
        const marker = { id: effect.id, ownerId: ps.playerId, kind: 'fear', row, col, active: true };
        (battle.commandTiles || (battle.commandTiles = [])).push(marker);
        battle.on('tick', () => {
          if (used) return;
          const enemy = battle.enemies.find(e => e.alive && Math.abs(e.x - col) < .5 && Math.abs(e.y - row) < .5);
          if (enemy) { used = true; marker.active = false; battle.applyStatus(enemy, 'fear', { duration: 3, source: null }); }
        });
      }
      if (d.kind === 'treasure' && battle.kind !== 'unite') {
        const treasure = ps.units.find(u => u.uid === d.uid && u.kind === 'token');
        if (!treasure) continue;
        battle.on('tick', () => {
          if (!treasure.alive) return;
          if (battle.enemies.some(e => e.alive && Math.abs(e.x - treasure.x) < .5 && Math.abs(e.y - treasure.y) < .5)) battle.retreat(treasure, { permanent: true, reason: 'expired' });
        });
        battle.on('battleEnd', ({ result }) => {
          if (treasure.alive && result.perPlayer[ps.playerId]) result.perPlayer[ps.playerId].coins++;
        });
      }
    }
  }
}
