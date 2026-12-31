// Persistent strategy fields are reconciled from authoritative view/snapshot state, not cosmetic event timing.
// [ASSUMED] Screenshot-matched field shader; the client's old chaosbuff prefab is a different red/blue-arrow cue.
const VERTEX = `precision highp float;
attribute vec2 aVertexPosition; attribute vec2 aTextureCoord;
uniform mat3 translationMatrix; uniform mat3 projectionMatrix; varying vec2 vUv;
void main(){ vUv=aTextureCoord; gl_Position=vec4((projectionMatrix*translationMatrix*vec3(aVertexPosition,1.)).xy,0.,1.); }`;
const FRAGMENT = `precision mediump float;
varying vec2 vUv; uniform float uTime;
float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fog(vec2 p){float n=0.,a=.5;for(int i=0;i<4;i++){n+=a*noise(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return n;}
void main(){vec2 p=vUv-.5;float t=uTime*.15;float n=fog(vUv*4.+vec2(t,-t));
float f=fog(vUv*7.+vec2(n*2.,t*.8));float veins=pow(1.-abs(sin((p.x+p.y+n*.7)*14.-t*2.)),5.);
vec3 col=mix(vec3(.12,.10,.25),vec3(.43,.34,.72),f*.8+veins*.3);
float edge=smoothstep(0.,.025,min(min(vUv.x,vUv.y),min(1.-vUv.x,1.-vUv.y)));
float alpha=edge*(.42+n*.22+veins*.12);gl_FragColor=vec4(col*alpha,alpha);}`;

export class StrategyTileFx {
  constructor({ P, layer, ofx, cam, heightAt }) {
    this.ofx = ofx; this.cam = cam; this.heightAt = heightAt;
    this.P = P; this.layer = layer;
    this.handles = new Map();
    this.graphics = new P.Graphics();
    layer.addChild(this.graphics);
  }

  sync(markers, time = 0) {
    const wanted = new Map((Array.isArray(markers) ? markers : [])
      .filter(m => m?.kind === 'fear' && Number.isInteger(m.row) && Number.isInteger(m.col))
      .map(m => [m.id, m]));
    for (const [id, h] of this.handles) {
      if (!wanted.has(id) || !h.alive) { h.kill(); this.handles.delete(id); }
    }
    const g = this.graphics;
    g.clear();
    for (const [id, m] of wanted) {
      const z = this.heightAt(m.row, m.col) || 0;
      if (this.handles.has(id) && !this.ofx.active) { this.handles.get(id).kill(); this.handles.delete(id); }
      if (!this.handles.has(id) && this.ofx.active) {
        const P = this.P, positions = new Float32Array(8);
        const geometry = new P.Geometry().addAttribute('aVertexPosition',positions,2)
          .addAttribute('aTextureCoord',new Float32Array([0,0,1,0,1,1,0,1]),2).addIndex([0,1,2,0,2,3]);
        const shader = P.Shader.from(VERTEX,FRAGMENT,{uTime:time});
        const mesh = new P.Mesh(geometry,shader);
        this.layer.addChild(mesh);
        const h = { effect:mesh,alive:true,positions,shader,kill(){this.alive=false;mesh.destroy({geometry:true,shader:true});} };
        this.handles.set(id,h);
      }
      const cam = this.cam();
      const corners = [[-.48,-.48],[.48,-.48],[.48,.48],[-.48,.48]]
        .flatMap(([x,y]) => { const p = cam.project(m.col + x, m.row + y, z + .035); return [p.x,p.y]; });
      const handle = this.handles.get(id);
      if (handle) {
        handle.positions.set(corners); handle.effect.geometry.getBuffer('aVertexPosition').update();
        handle.shader.uniforms.uTime = time;
        continue;
      }
      // Readable inexpensive fallback when the official effects tier is off/unavailable.
      g.lineStyle(1,0x9574dc,.65).beginFill(0x3e286d,.5).drawPolygon(corners).endFill();
      for (let i = 0; i < 4; i++) {
        const a = time * .7 + i * Math.PI / 2;
        const points = [0,.12,.24,.36,.44].flatMap(r => {
          const angle = a + r * 5, p = cam.project(m.col + Math.cos(angle) * r, m.row + Math.sin(angle) * r, z + .05);
          return [p.x,p.y];
        });
        g.lineStyle(2,0x8d79d6,.4).moveTo(points[0],points[1]);
        for (let j = 2; j < points.length; j += 2) g.lineTo(points[j],points[j+1]);
      }
    }
  }

  clear() { for (const h of this.handles.values()) h.kill(); this.handles.clear(); this.graphics.clear(); }
  destroy() { this.clear(); this.graphics.destroy(); }
}
