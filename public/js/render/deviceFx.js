// render/deviceFx.js — the official device effects of the m10 盐坨子炮 (设置「官方特效」): the cannon's firing animation
// on its own tile and its shell's explosion on the landing tile, played through the official effects layer (render/vfx)
// with the prefabs `tools/local-extract/extract.py --only fx --fx-keys trap_cnnon_attack_start,trap_cnnon_explode_1`
// exports (battle/prefabs/effects/trap.ab). The procedural layer (render/fx) always draws the shot itself; these only
// take the muzzle flash's / the blast's place, so a host without the extracted effects — or with 官方特效 off — keeps
// the procedural ones. The shell's timing stays with the procedural shot: render/fx asks here when it is fired
// (ctx.onCannonShot) and when it lands (ctx.onCannonImpact).

import { boardToUnity, quatAxis, quatRotate } from './vfx/math.js';

/** The cannon's firing prefab (trace/recoil/muzzle) and its landing explosion. */
export const CANNON_FX_KEYS = Object.freeze({ shot: 'trap_cnnon_attack_start', impact: 'trap_cnnon_explode_1' });

/** Battle seconds the one-shots may play: the firing clip's flash and recoil are in its first seconds, the explosion
 *  keeps its smoke; the 6 s rhythm would otherwise stack whole clips on one tile. */
const SHOT_TTL = 2.4, IMPACT_TTL = 3;
// The firing prefab's flash and the first ball-animation key share this baked Unity position.
// The flash points along +Y in the prefab. Rebase it to the web board's cannon muzzle before rotating it.
const SHOT_ORIGIN = [5, 0.4249, -7.4477];
const MUZZLE_REACH = 0.55;
const MUZZLE_HEIGHT = 0.55;

export class DeviceFx {
  /** @param {import('./vfx/system.js').OfficialFx | null} ofx the official effects layer */
  constructor(ofx) {
    this.ofx = ofx;
    this.preloads = new Map();
  }

  preload() {
    const ofx = this.ofx;
    if (!ofx?.active) return;
    const half = ofx.lite;
    if (this.preloads.has(half)) return this.preloads.get(half);
    const keys = Object.values(CANNON_FX_KEYS);
    const pending = ofx.lib.preload(keys, { half }).then(() => {
      if (ofx.active && ofx.lite === half) ofx.warm(keys);
    }).catch(() => { this.preloads.delete(half); });
    this.preloads.set(half, pending);
    return pending;
  }

  /**
   * The cannon fires from (x, y) standing on the ground height z. True when the official prefab played.
   * @returns {boolean}
   */
  shot(x, y, z, targetX, targetY) {
    const angle = Math.atan2(targetY - y, targetX - x);
    const mountRot = quatAxis(0, 0, 1, angle - Math.PI / 2);
    const offset = quatRotate(mountRot, SHOT_ORIGIN);
    const pos = boardToUnity(x + MUZZLE_REACH * Math.cos(angle), y + MUZZLE_REACH * Math.sin(angle), z + MUZZLE_HEIGHT);
    for (let axis = 0; axis < 3; axis++) pos[axis] -= offset[axis];
    // FollowMountPoint uses the mount's world rotation. Keep the art's original pitch.
    return this._play(CANNON_FX_KEYS.shot, { pos, groundZ: -z, mountRot }, { ttl: SHOT_TTL });
  }

  /**
   * The shell lands at (x, y, z). True when the official prefab played.
   * @returns {boolean}
   */
  impact(x, y, z) {
    return this._play(CANNON_FX_KEYS.impact, { pos: boardToUnity(x, y, z), groundZ: -z }, { ttl: IMPACT_TTL, important: true });
  }

  _play(key, place, opts) {
    const ofx = this.ofx;
    if (!ofx?.active) return false;
    if (!ofx.lib.def(key)) {
      this.preload();
      return false;
    }
    return !!ofx.spawn(key, place, opts)?.effect;
  }
}
