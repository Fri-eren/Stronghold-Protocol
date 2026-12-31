// The board and actors use separate WebGL contexts. Cache an opaque depth image
// of the actual board geometry, then clip actor pixels against it in Pixi.
const FRAGMENT = `
precision highp float;
varying vec2 vTextureCoord;
uniform sampler2D uSampler;
uniform sampler2D boardDepth;
uniform vec4 inputSize;
uniform vec4 outputFrame;
uniform vec2 viewport;
uniform vec4 optics;
uniform float groundY;
uniform float depthPass;
void main() {
  vec4 color = texture2D(uSampler, vTextureCoord);
  vec2 pixel = outputFrame.xy + vTextureCoord * inputSize.xy;
  vec2 uv = pixel / viewport;
  vec2 encoded = texture2D(boardDepth, uv).rg;
  float board = (encoded.r + encoded.g / 255.0) * 100.0;
  float rayY = optics.x - (pixel.y - optics.z) / optics.w * optics.y;
  float actor = groundY / max(0.0001, rayY);
  // Small depth bias avoids clipping feet against their own floor.
  float visible = max(step(rayY, 0.0), step(actor - 0.04, board));
  if (depthPass > 0.5) {
    float d = clamp(actor / 100.0, 0.0, 0.999);
    vec2 enc = fract(d * vec2(1.0, 255.0));
    enc.x -= enc.y / 255.0;
    float coverage = color.a * visible;
    if (coverage <= 0.0) discard;
    gl_FragColor = vec4(enc, 0.0, coverage);
  } else {
    gl_FragColor = color * visible;
  }
}`;

export class BoardOcclusion {
  constructor(P) {
    this.P = P;
    this.canvas = document.createElement('canvas');
    this.context = this.canvas.getContext('2d');
    this.texture = P.Texture.from(this.canvas, { scaleMode: P.SCALE_MODES.NEAREST });
    this.filters = new Map();
    this.materials = new Map();
    this.key = '';
  }

  capture(board, cam) {
    const T = board.THREE, renderer = board.renderer;
    const meshes = [];
    board.scene.updateMatrixWorld(true);
    board.scene.traverseVisible(m => { if (m.isMesh) meshes.push(m); });
    const key = `${cam.version}:${board.canvas.width}:${board.canvas.height}:` +
      meshes.map(m => `${m.id}:${m.material?.id}:${m.material?.depthWrite}:${m.matrixWorld.elements.join(',')}`).join(';');
    if (key === this.key && this.board === board && this.camera === cam) return;
    const saved = [];
    const background = board.scene.background;
    const clear = renderer.getClearColor(new T.Color()).clone();
    const clearAlpha = renderer.getClearAlpha();
    try {
      for (const mesh of meshes) {
        const original = mesh.material;
        saved.push([mesh, original, mesh.visible]);
        // Gates, glass and particle-like blended decorations do not form walls.
        if (Array.isArray(original) || !original.depthWrite) { mesh.visible = false; continue; }
        let material = this.materials.get(original);
        if (!material) {
          const map = original.uniforms?.uMap?.value || original.map || null;
          const cutoff = original.uniforms?.uCutoff?.value || original.alphaTest || 0;
          material = new T.ShaderMaterial({
            side: original.side,
            uniforms: { map: { value: map }, cutoff: { value: map ? cutoff : 0 } },
            vertexShader: `varying float distanceToCamera; varying vec2 texcoord;
              void main() { vec4 p = modelViewMatrix * vec4(position, 1.0);
                distanceToCamera = -p.z; texcoord = uv; gl_Position = projectionMatrix * p; }`,
            fragmentShader: `varying float distanceToCamera; varying vec2 texcoord;
              uniform sampler2D map; uniform float cutoff;
              void main() { if (cutoff > 0.0 && texture2D(map, texcoord).a < cutoff) discard;
                float d = clamp(distanceToCamera / 100.0, 0.0, 0.999);
                vec2 enc = fract(d * vec2(1.0, 255.0)); enc.x -= enc.y / 255.0;
                gl_FragColor = vec4(enc, 0.0, 1.0); }`,
          });
          this.materials.set(original, material);
        }
        mesh.material = material;
      }
      board.scene.background = null;
      renderer.setClearColor(0xffff00, 1);
      renderer.render(board.scene, board.camera);
      if (this.canvas.width !== board.canvas.width || this.canvas.height !== board.canvas.height) {
        this.canvas.width = board.canvas.width; this.canvas.height = board.canvas.height;
      }
      this.context.drawImage(board.canvas, 0, 0);
      this.texture.baseTexture.setSize(this.canvas.width, this.canvas.height);
      this.texture.baseTexture.update();
      this.key = key; this.board = board; this.camera = cam;
    } finally {
      for (const [mesh, material, visible] of saved) { mesh.material = material; mesh.visible = visible; }
      board.scene.background = background;
      renderer.setClearColor(clear, clearAlpha);
      renderer.render(board.scene, board.camera);
    }
  }

  update(board, cam, views, width, height, dragged) {
    if (board && !board.lost && views.some(view => view.root && view !== dragged)) this.capture(board, cam);
    const live = new Set();
    for (const view of views) {
      if (!view.root) continue;
      live.add(view.root);
      let filter = this.filters.get(view.root);
      if (!filter && board) {
        filter = new this.P.Filter(undefined, FRAGMENT, { boardDepth: this.texture,
          viewport: new Float32Array(2), optics: new Float32Array(4), groundY: 0, depthPass: 0 });
        // Match the active target: the battle canvas uses the selected pixel ratio, while the pen depth pass uses 1×.
        filter.resolution = null;
        view.root.filters = [...(view.root.filters || []), filter];
        this.filters.set(view.root, filter);
      }
      if (!filter) continue;
      filter.enabled = !!board && !board.lost && view !== dragged;
      const u = filter.uniforms;
      u.viewport[0] = width; u.viewport[1] = height;
      u.optics[0] = cam._s; u.optics[1] = cam._c;
      u.optics[2] = cam.cy; u.optics[3] = cam._k;
      // Every sprite stands in the vertical plane of its world position, including while airborne.
      u.groundY = view.y - cam._py;
    }
    for (const [root, filter] of this.filters) if (!live.has(root)) {
      if (!root.destroyed) root.filters = (root.filters || []).filter(f => f !== filter);
      filter.destroy(); this.filters.delete(root);
    }
  }

  destroy() {
    for (const [root, filter] of this.filters) {
      if (!root.destroyed) root.filters = (root.filters || []).filter(f => f !== filter);
      filter.destroy();
    }
    for (const material of this.materials.values()) material.dispose();
    this.filters.clear(); this.materials.clear(); this.texture.destroy(true);
  }
}
