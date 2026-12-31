// Scene-wide authored loops are separate from the baked scene geometry. Match exact scene ids only.
export class MapEffects {
  constructor(ofx) { this.ofx = ofx; this.key = null; this.handle = null; }
  sync(stage) {
    const scene = stage?.sceneId || stage?.id;
    const key = typeof scene === 'string' ? `mapeff_${scene}` : null;
    if (key !== this.key || !this.ofx.active || this.handle && !this.handle.alive) {
      this.handle?.kill(); this.handle = null; this.key = key;
    }
    if (!this.handle && key && this.ofx.active && this.ofx.lib.has(key)) {
      this.handle = this.ofx.spawn(key, { pos: [0,0,0], groundZ: 0 }, { loop: true, important: true });
    }
  }
  destroy() { this.handle?.kill(); this.handle = null; }
}
