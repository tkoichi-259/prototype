import * as THREE from "../../../shared/lib/three/three.module.min.js";
import { radicalInverse } from "../../../shared/core/random.js";

export { smooth, lerp, track } from "../../../shared/core/easing.js";
export { mulberry32 } from "../../../shared/core/random.js";
export { NOISE } from "../../../shared/shaders/noise.js";

// 描く解像度。書き出しと静止画は 1920×1080、再生中は端末の速さに合わせて下げる
export let WIDTH = 1920;
export let HEIGHT = 1080;
export function setResolution(height) {
  HEIGHT = height;
  WIDTH = (height * 16) / 9;
}

// 粒子は解析的なボケ円で描く。レンズ位置の積算だけに任せると、小さく明るい粒がサンプル数ぶんの点に割れる
export const SPRITE_VERT = /* glsl */ `
uniform mat4 uView0, uProj0; uniform float uFocus, uAperture, uPxScale;
varying float vBlur;
// size: 半径（ワールド単位）。戻り値は面積比で薄めた不透明度の係数
float placeSprite(vec3 world, float size, float minPx){
  vec4 mv=uView0*vec4(world,1.0);
  gl_Position=uProj0*mv;
  float z=max(-mv.z,1e-3);
  float px=size*uPxScale/z;
  float coc=uAperture*abs(z-uFocus)/uFocus*uPxScale/z;
  float r=max(px,minPx)+coc;
  vBlur=smoothstep(2.0,8.0,coc)*coc/(px+coc+0.001);
  float k=(px*px)/(r*r);
  r=min(r,250.0);
  gl_PointSize=2.0*r+1.0;
  if(-mv.z<0.05) gl_Position=vec4(2.0,2.0,2.0,1.0);
  return k;
}
`;
export const SPRITE_FRAG = /* glsl */ `
varying float vBlur;
float spriteShape(){
  vec2 q=gl_PointCoord*2.0-1.0; float d=dot(q,q);
  if(d>1.0) discard;
  float soft=exp(-d*3.2)*(1.0-d)*3.0;
  float r=sqrt(d);
  float disc=(1.0-smoothstep(0.86,1.0,r))*(0.82+0.42*smoothstep(0.55,0.93,r));
  return mix(soft,disc,vBlur);
}
`;

export function spriteUniforms() {
  return {
    uView0: { value: new THREE.Matrix4() }, uProj0: { value: new THREE.Matrix4() },
    uFocus: { value: 1 }, uAperture: { value: 0 }, uPxScale: { value: 1 },
  };
}

export const PREMULTIPLIED = {
  transparent: true, depthWrite: false, depthTest: true, blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
};

const quadScene = new THREE.Scene();
const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
quad.frustumCulled = false;
quadScene.add(quad);

export function pass(renderer, material, target) {
  quad.material = material;
  renderer.setRenderTarget(target);
  renderer.render(quadScene, quadCamera);
}

export function screenMaterial(uniforms, fragmentShader, extra = {}) {
  return new THREE.ShaderMaterial({
    uniforms, fragmentShader, depthTest: false, depthWrite: false,
    vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }",
    ...extra,
  });
}

// 背景用。画面の各画素が見ている向き（ワールド座標）を vDir に渡す
export const SKY_VERT = /* glsl */ `
uniform mat4 uInvViewProj; varying vec3 vDir;
void main(){
  vec4 a=uInvViewProj*vec4(position.xy,-1.0,1.0); vec4 b=uInvViewProj*vec4(position.xy,1.0,1.0);
  vDir=b.xyz/b.w-a.xyz/a.w; gl_Position=vec4(position.xy,0.99999,1.0);
}`;

// 1 コマを count 回描いて平均する。サンプルごとに時刻・レンズ上の位置・画素内の位置をずらし、
// モーションブラー・被写界深度・アンチエイリアスを同時に得る。並びは固定なので再描画しても一致する
export class Accumulator {
  constructor(renderer) {
    this.renderer = renderer;
    this.sample = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { type: THREE.HalfFloatType, generateMipmaps: false, depthBuffer: true });
    this.add = screenMaterial(
      { uMap: { value: this.sample.texture }, uWeight: { value: 1 } },
      "varying vec2 vUv; uniform sampler2D uMap; uniform float uWeight; void main(){ gl_FragColor=vec4(clamp(texture2D(uMap,vUv).rgb,0.0,60.0)*uWeight,1.0); }",
      { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation },
    );
    this.invViewProj = new THREE.Matrix4();
  }

  resize() {
    this.sample.setSize(WIDTH, HEIGHT);
  }

  // draw(time, i) が this.sample に 1 サンプル描く
  run(target, t, count, shutter, camera, lens, uniforms, draw) {
    const { renderer } = this;
    renderer.setRenderTarget(target);
    renderer.clear();
    this.add.uniforms.uWeight.value = 1 / count;
    for (let i = 0; i < count; i++) {
      const time = t + (radicalInverse(i, 2) - 0.5 + 0.5 / count) * shutter;
      const view = lens(time);
      camera.fov = view.fov;
      camera.position.copy(view.position);
      camera.lookAt(view.target);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      const p = camera.projectionMatrix.elements;
      p[8] += (radicalInverse(i, 3) - 0.5) * 2 / WIDTH;
      p[9] += (radicalInverse(i, 5) - 0.5) * 2 / HEIGHT;
      uniforms.uView0.value.copy(camera.matrixWorldInverse);
      uniforms.uProj0.value.copy(camera.projectionMatrix);
      uniforms.uFocus.value = view.focus;
      uniforms.uAperture.value = view.aperture;
      uniforms.uPxScale.value = p[5] * HEIGHT / 2;
      this.invViewProj.copy(camera.matrixWorld).multiply(new THREE.Matrix4().copy(camera.projectionMatrix).invert());

      // レンズ上の点へ目をずらし、ピント面が動かないよう投影を逆にずらす
      const radius = Math.sqrt((i + 0.5) / count) * view.aperture;
      const dx = Math.cos(i * 2.399963) * radius;
      const dy = Math.sin(i * 2.399963) * radius;
      const m = camera.matrixWorld.elements;
      camera.position.x += m[0] * dx + m[4] * dy;
      camera.position.y += m[1] * dx + m[5] * dy;
      camera.position.z += m[2] * dx + m[6] * dy;
      camera.updateMatrixWorld();
      p[8] -= p[0] * dx / view.focus;
      p[9] -= p[5] * dy / view.focus;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

      draw(time, i);
      renderer.autoClear = false;
      pass(renderer, this.add, target);
      renderer.autoClear = true;
    }
  }
}
