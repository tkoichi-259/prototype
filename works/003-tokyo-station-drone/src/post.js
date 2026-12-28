// 仕上げ: 光のにじみ（7 段の縮小と拡大）、階調、色の調整、周辺の落ち込み、粒状感
import * as THREE from "../../../shared/lib/three/three.module.min.js";
import { NOISE } from "../../../shared/shaders/noise.js";
import { pass, screenMaterial } from "./kit.js";

const LEVELS = 7;

export function createPost(renderer) {
  const target = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  const down = Array.from({ length: LEVELS }, target);
  const up = Array.from({ length: LEVELS - 1 }, target);
  const reduce = screenMaterial({ uMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } }, `
    varying vec2 vUv; uniform sampler2D uMap; uniform vec2 uTexel; uniform float uFirst;
    vec3 g(float x,float y){ vec3 c=texture2D(uMap,vUv+vec2(x,y)*uTexel).rgb; return uFirst>0.5?c/(1.0+max(c.r,max(c.g,c.b))*0.05):c; }
    void main(){
      vec3 c=g(0.,0.)*0.125+(g(-2.,-2.)+g(2.,-2.)+g(-2.,2.)+g(2.,2.))*0.03125+(g(0.,-2.)+g(0.,2.)+g(-2.,0.)+g(2.,0.))*0.0625+(g(-1.,-1.)+g(1.,-1.)+g(-1.,1.)+g(1.,1.))*0.125;
      // 灯りの芯だけをにじませる。照らされた煉瓦や石（およそ 1.5 以下）は対象にしない
      if(uFirst>0.5) c*=smoothstep(1.5,4.5,max(c.r,max(c.g,c.b)));
      gl_FragColor=vec4(c,1.0);
    }`);
  const expand = screenMaterial({ uMap: { value: null }, uSame: { value: null }, uTexel: { value: new THREE.Vector2() } }, `
    varying vec2 vUv; uniform sampler2D uMap, uSame; uniform vec2 uTexel;
    vec3 g(float x,float y){ return texture2D(uMap,vUv+vec2(x,y)*uTexel).rgb; }
    void main(){
      vec3 c=g(0.,0.)*4.0+(g(-1.,0.)+g(1.,0.)+g(0.,-1.)+g(0.,1.))*2.0+g(-1.,-1.)+g(1.,-1.)+g(-1.,1.)+g(1.,1.);
      gl_FragColor=vec4(mix(texture2D(uSame,vUv).rgb,c/16.0,0.60),1.0);
    }`);
  const finish = screenMaterial({ uMap: { value: null }, uBloom: { value: null }, uFade: { value: 1 }, uFrame: { value: 0 } }, `
    ${NOISE}
    varying vec2 vUv; uniform sampler2D uMap, uBloom; uniform float uFade; uniform int uFrame;
    // ACES（Stephen Hill の近似）。灯りの芯が原色のまま張り付かず、白へ抜ける
    vec3 aces(vec3 c){
      c=mat3(0.59719,0.07600,0.02840,0.35458,0.90834,0.13383,0.04823,0.01566,0.83777)*c;
      c=(c*(c+0.0245786)-0.000090537)/(c*(0.983729*c+0.4329510)+0.238081);
      return clamp(mat3(1.60475,-0.10208,-0.00327,-0.53108,1.10813,-0.07276,-0.07367,-0.00605,1.07602)*c,0.0,1.0);
    }
    void main(){
      vec2 q=(vUv-0.5)*vec2(1.0,0.62);
      // にじみの外側は赤へ寄せる（フィルムの裏面で跳ね返った光の色）
      vec3 glow=texture2D(uBloom,vUv).rgb; vec3 c=texture2D(uMap,vUv).rgb+glow*0.26*mix(vec3(1.06,0.97,0.90),vec3(1.0),smoothstep(0.0,1.5,max(glow.r,max(glow.g,glow.b))));
      c*=1.0-0.42*smoothstep(0.03,0.36,dot(q,q));
      c*=2.0;
      float l=dot(c,vec3(0.2126,0.7152,0.0722));
      // 暗部はほぼ中性のまま、ごくわずかに冷やす。暖色と冷白の対比は光源の色だけで作る
      c*=mix(vec3(0.97,0.99,1.05),vec3(1.0),smoothstep(0.0,0.10,l));
      c=max(mix(vec3(l),c,1.04),0.0);
      c=aces(c);
      // 中間を締める S 字。黒の底は、写真のセンサーの雑音ぶんだけ残す
      c=mix(c,c*c*(3.0-2.0*c),0.30)+vec3(0.0011,0.0011,0.0013); c*=uFade;
      c=mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1.0/2.4))-0.055,step(0.0031308,c));
      // 粒状感は、夜空の階調の縞を隠す役も兼ねる
      vec3 h=hash3i(ivec3(gl_FragCoord.xy,uFrame)); float g=h.x+h.y-1.0;
      c+=g*(0.010*(1.0-0.6*min(l,1.0))*uFade+0.0035);
      gl_FragColor=vec4(clamp(c,0.0,1.0),1.0);
    }`);

  function resize(w, h) {
    for (const list of [down, up]) list.forEach((d, i) => d.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
  }

  function post(map, fade, frame) {
    let source = map;
    down.forEach((d, i) => {
      reduce.uniforms.uMap.value = source.texture;
      reduce.uniforms.uTexel.value.set(1 / source.width, 1 / source.height);
      reduce.uniforms.uFirst.value = i === 0 ? 1 : 0;
      pass(renderer, reduce, d);
      source = d;
    });
    for (let i = LEVELS - 2; i >= 0; i--) {
      expand.uniforms.uMap.value = source.texture;
      expand.uniforms.uSame.value = down[i].texture;
      expand.uniforms.uTexel.value.set(1 / source.width, 1 / source.height);
      pass(renderer, expand, up[i]);
      source = up[i];
    }
    const u = finish.uniforms;
    u.uMap.value = map.texture;
    u.uBloom.value = up[0].texture;
    u.uFade.value = fade;
    u.uFrame.value = frame;
    pass(renderer, finish, null);
  }
  return { post, resize };
}
