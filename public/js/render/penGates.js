import { GATE_TINT, gatePulse } from './board3d/scene.js';

// Three draws the entire gate into the map. Pixi adds back only the fragments
// that are closer than a preview actor and were covered by that actor's canvas.
const VERTEX = `
precision highp float;
attribute vec2 aVertexPosition;
attribute vec3 aUvq;
uniform mat3 projectionMatrix;
uniform mat3 translationMatrix;
varying vec2 vPixel;
varying vec3 vUvq;
void main() {
  vec3 pixel = translationMatrix * vec3(aVertexPosition, 1.0);
  gl_Position = vec4((projectionMatrix * pixel).xy, 0.0, 1.0);
  vPixel = pixel.xy;
  vUvq = aUvq;
}`;

const FRAGMENT = `
precision highp float;
varying vec2 vPixel;
varying vec3 vUvq;
uniform sampler2D gateMap;
uniform sampler2D boardDepth;
uniform sampler2D actorDepth;
uniform vec2 viewport;
uniform vec3 tint;
uniform float pulse;
void main() {
  vec2 uv = vPixel / viewport;
  vec4 actor = texture2D(actorDepth, uv);
  if (actor.a <= 0.0) discard;
  float actorZ = (actor.r + actor.g / 255.0) * 100.0;
  vec2 encoded = texture2D(boardDepth, uv).rg;
  float boardZ = (encoded.r + encoded.g / 255.0) * 100.0;
  float gateZ = 1.0 / vUvq.z;
  if (gateZ >= actorZ || gateZ > boardZ + 0.04) discard;
  vec4 texel = texture2D(gateMap, vUvq.xy / vUvq.z);
  vec3 glow = 2.0 * tint * texel.rgb * clamp(2.0 * pulse * texel.a, 0.0, 1.0);
  gl_FragColor = vec4(glow * actor.a, 0.0);
}`;

export class PenGates {
  constructor(P, layer, occlusion, renderer) {
    this.P = P;
    this.layer = layer;
    this.occlusion = occlusion;
    this.renderer = renderer;
    this.captureLayer = new P.Container();
    this.captureLayer.sortableChildren = true;
    this.data = null;
  }

  update(board, cam, time, width, height, views) {
    const data = board?.penGateGeometry ?? null;
    if (data !== this.data) {
      this.clearMesh();
      if (data) this.build(data, board.pack.images.gate);
    }
    if (!this.mesh) return;
    this.mesh.visible = false;
    if (this.cam !== cam || this.camVersion !== cam.version) this.project(cam, data);
    const bounds = this.bounds;
    if (bounds.right <= 0 || bounds.bottom <= 0 || bounds.left >= width || bounds.top >= height) return;
    const actors = [];
    for (const { root } of views) {
      const filter = this.occlusion.filters.get(root);
      if (!filter?.enabled || !root.parent || !root.visible || !root.renderable || root.alpha <= 0) continue;
      const rect = root.getBounds();
      if (rect.right < bounds.left || rect.bottom < bounds.top || rect.left > bounds.right || rect.top > bounds.bottom) continue;
      actors.push({ root, filter, parent: root.parent, blendMode: filter.blendMode });
    }
    if (!actors.length) return;
    this.capture(actors, width, height);
    const uniforms = this.mesh.shader.uniforms;
    uniforms.pulse = gatePulse(time);
    uniforms.viewport[0] = width;
    uniforms.viewport[1] = height;
    this.mesh.visible = true;
  }

  project(cam, data) {
    this.cam = cam;
    this.camVersion = cam.version;
    const projected = { x: 0, y: 0, s: 0, depth: 0 };
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (let i = 0, j = 0; i < data.position.length; i += 3, j += 2) {
      cam.project(data.position[i], data.position[i + 1], data.position[i + 2], projected);
      const q = 1 / projected.depth;
      this.position.data[j] = projected.x;
      this.position.data[j + 1] = projected.y;
      left = Math.min(left, projected.x);
      top = Math.min(top, projected.y);
      right = Math.max(right, projected.x);
      bottom = Math.max(bottom, projected.y);
      this.uvq.data[i] = data.uv[j] * q;
      this.uvq.data[i + 1] = (1 - data.uv[j + 1]) * q;
      this.uvq.data[i + 2] = q;
    }
    this.bounds = { left, top, right, bottom };
    this.position.update();
    this.uvq.update();
  }

  capture(actors, width, height) {
    if (!this.actorDepth) {
      this.actorDepth = this.P.RenderTexture.create({ width, height, scaleMode: this.P.SCALE_MODES.NEAREST });
    } else if (this.actorDepth.width !== width || this.actorDepth.height !== height) {
      this.actorDepth.resize(width, height);
    }
    this.mesh.shader.uniforms.actorDepth = this.actorDepth;
    try {
      for (const { root, filter } of actors) {
        this.captureLayer.addChild(root);
        // Keep depth unpremultiplied in the offscreen texture. The nearest
        // nontransparent silhouette supplies both the depth and its coverage.
        filter.blendMode = this.P.BLEND_MODES.NONE;
        filter.uniforms.depthPass = 1;
      }
      this.renderer.render(this.captureLayer, { renderTexture: this.actorDepth, clear: true });
    } finally {
      for (const { root, filter, parent, blendMode } of actors) {
        filter.uniforms.depthPass = 0;
        filter.blendMode = blendMode;
        parent.addChild(root);
      }
    }
  }

  build(data, image) {
    const P = this.P;
    this.data = data;
    this.position = new P.Buffer(new Float32Array(data.position.length / 3 * 2), false);
    this.uvq = new P.Buffer(new Float32Array(data.position.length), false);
    const geometry = new P.Geometry()
      .addAttribute('aVertexPosition', this.position, 2)
      .addAttribute('aUvq', this.uvq, 3)
      .addIndex(data.index);
    this.texture = new P.Texture(new P.BaseTexture(image, { alphaMode: P.ALPHA_MODES.NPM }));
    const shader = P.Shader.from(VERTEX, FRAGMENT, {
      gateMap: this.texture, boardDepth: this.occlusion.texture, actorDepth: P.Texture.EMPTY, viewport: new Float32Array(2), tint: GATE_TINT.start.rgb, pulse: 0,
    });
    this.mesh = new P.Mesh(geometry, shader);
    this.mesh.blendMode = P.BLEND_MODES.ADD;
    this.layer.addChild(this.mesh);
  }

  clearMesh() {
    if (!this.mesh) return;
    const { shader } = this.mesh;
    this.mesh.destroy();
    shader.destroy();
    this.texture.destroy(true);
    this.mesh = this.data = this.cam = null;
  }

  destroy() {
    this.clearMesh();
    this.actorDepth?.destroy(true);
    this.captureLayer.destroy();
  }
}
