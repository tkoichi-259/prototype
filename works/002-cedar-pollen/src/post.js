// 仕上げ: 幕の重ね合わせ、光条、にじみ、階調、粒状感
import * as THREE from "../../../shared/lib/three/three.module.min.js";
import { WIDTH, HEIGHT, NOISE, pass, screenMaterial } from "./lib.js";

const LEVELS = 6;

export function createPost(renderer) {
  const target = (w, h) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false });
  const mixed = target(WIDTH, HEIGHT);
  const shaftA = target(WIDTH / 2, HEIGHT / 2);
  const shaftB = target(WIDTH / 2, HEIGHT / 2);
  const down = Array.from({ length: LEVELS }, (_, i) => target(WIDTH >> (i + 1), HEIGHT >> (i + 1)));
  const up = Array.from({ length: LEVELS - 1 }, (_, i) => target(WIDTH >> (i + 1), HEIGHT >> (i + 1)));

  const mix = screenMaterial({ uA: { value: null }, uB: { value: null }, uMix: { value: 0 }, uZoomA: { value: 1 }, uZoomB: { value: 1 } }, `
    varying vec2 vUv; uniform sampler2D uA, uB; uniform float uMix, uZoomA, uZoomB;
    void main(){
      vec3 a=texture2D(uA,(vUv-0.5)/uZoomA+0.5).rgb;
      if(uMix<=0.0){ gl_FragColor=vec4(a,1.0); return; }
      vec3 b=texture2D(uB,(vUv-0.5)/uZoomB+0.5).rgb;
      gl_FragColor=vec4(mix(a,b,uMix),1.0);
    }`);
  // 太陽から放射状に、明るい画素だけを引き伸ばす
  const shaft = screenMaterial({ uMap: { value: null }, uSun: { value: new THREE.Vector2() }, uFirst: { value: 1 }, uLength: { value: 0.5 }, uThreshold: { value: 0.8 } }, `
    varying vec2 vUv; uniform sampler2D uMap; uniform vec2 uSun; uniform float uFirst, uLength, uThreshold;
    void main(){
      vec2 d=(uSun-vUv)*uLength; vec3 c=vec3(0.0); float w=0.0;
      for(int i=0;i<48;i++){
        float f=(float(i)+0.5)/48.0; vec2 q=vUv+d*f; vec3 s=texture2D(uMap,q).rgb;
        if(uFirst>0.5){
          float l=dot(s,vec3(0.3,0.5,0.2)); s*=smoothstep(uThreshold,uThreshold*2.5,l); s=min(s,vec3(5.0));
          vec2 e=smoothstep(vec2(0.0),vec2(0.03),q)*smoothstep(vec2(0.0),vec2(0.03),1.0-q); s*=e.x*e.y;
        }
        float k=1.0-0.6*f; c+=s*k; w+=k;
      }
      gl_FragColor=vec4(c/w,1.0);
    }`);
  const reduce = screenMaterial({ uMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } }, `
    varying vec2 vUv; uniform sampler2D uMap; uniform vec2 uTexel; uniform float uFirst;
    vec3 g(float x,float y){ vec3 c=texture2D(uMap,vUv+vec2(x,y)*uTexel).rgb; return uFirst>0.5?c/(1.0+max(c.r,max(c.g,c.b))*0.08):c; }
    void main(){
      vec3 c=g(0.,0.)*0.125+(g(-2.,-2.)+g(2.,-2.)+g(-2.,2.)+g(2.,2.))*0.03125+(g(0.,-2.)+g(0.,2.)+g(-2.,0.)+g(2.,0.))*0.0625+(g(-1.,-1.)+g(1.,-1.)+g(-1.,1.)+g(1.,1.))*0.125;
      gl_FragColor=vec4(c,1.0);
    }`);
  const expand = screenMaterial({ uMap: { value: null }, uSame: { value: null }, uTexel: { value: new THREE.Vector2() } }, `
    varying vec2 vUv; uniform sampler2D uMap, uSame; uniform vec2 uTexel;
    vec3 g(float x,float y){ return texture2D(uMap,vUv+vec2(x,y)*uTexel).rgb; }
    void main(){
      vec3 c=g(0.,0.)*4.0+(g(-1.,0.)+g(1.,0.)+g(0.,-1.)+g(0.,1.))*2.0+g(-1.,-1.)+g(1.,-1.)+g(-1.,1.)+g(1.,1.);
      gl_FragColor=vec4(mix(texture2D(uSame,vUv).rgb,c/16.0,0.62),1.0);
    }`);
  const finish = screenMaterial({
    uMap: { value: null }, uBloom: { value: null }, uShafts: { value: null }, uBloomAmount: { value: 0.1 }, uShaftAmount: { value: 0.3 },
    uShaftTint: { value: new THREE.Vector3(1, 1, 1) }, uExposure: { value: 1 }, uSaturation: { value: 1 }, uFade: { value: 1 }, uFrame: { value: 0 },
    uLift: { value: new THREE.Vector3() }, uContrast: { value: 1 },
  }, `
    ${NOISE}
    varying vec2 vUv; uniform sampler2D uMap, uBloom, uShafts; uniform float uBloomAmount, uShaftAmount, uExposure, uSaturation, uFade, uContrast; uniform int uFrame; uniform vec3 uShaftTint, uLift;
    // ACES (Stephen Hill の近似)。明部が黄色のまま張り付かず、白へ抜ける
    vec3 aces(vec3 c){
      c=mat3(0.59719,0.07600,0.02840,0.35458,0.90834,0.13383,0.04823,0.01566,0.83777)*c;
      c=(c*(c+0.0245786)-0.000090537)/(c*(0.983729*c+0.4329510)+0.238081);
      return clamp(mat3(1.60475,-0.10208,-0.00327,-0.53108,1.10813,-0.07276,-0.07367,-0.00605,1.07602)*c,0.0,1.0);
    }
    void main(){
      vec3 c=texture2D(uMap,vUv).rgb;
      c=mix(c,texture2D(uBloom,vUv).rgb,uBloomAmount);
      c+=texture2D(uShafts,vUv).rgb*uShaftAmount*uShaftTint;
      vec2 q=(vUv-0.5)*vec2(1.0,0.62); c*=1.0-0.95*dot(q,q);
      c=max(c*uExposure+uLift,0.0);
      c=0.18*pow(c/0.18,vec3(uContrast));
      float l=dot(c,vec3(0.2126,0.7152,0.0722)); c=max(mix(vec3(l),c,uSaturation),0.0);
      c=aces(c)*uFade;
      c=mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1.0/2.4))-0.055,step(0.0031308,c));
      // 粒状感は空の階調の縞を隠す役も兼ねる
      vec3 h=hash3i(ivec3(gl_FragCoord.xy,uFrame)); float g=h.x+h.y-1.0;
      c+=g*(0.016*(1.0-0.5*min(l,1.0))*smoothstep(0.0,0.04,uFade*l+0.004)+0.003);
      gl_FragColor=vec4(clamp(c,0.0,1.0),1.0);
    }`);

  const resize = () => {
    mixed.setSize(WIDTH, HEIGHT);
    for (const s of [shaftA, shaftB]) s.setSize(WIDTH / 2, HEIGHT / 2);
    for (const list of [down, up]) list.forEach((d, i) => d.setSize(WIDTH >> (i + 1), HEIGHT >> (i + 1)));
  };

  function post(a, b, blend, look, frame) {
    mix.uniforms.uA.value = a.texture;
    mix.uniforms.uB.value = (b || a).texture;
    mix.uniforms.uMix.value = blend;
    mix.uniforms.uZoomA.value = look.zoomA ?? 1;
    mix.uniforms.uZoomB.value = look.zoomB ?? 1;
    pass(renderer, mix, mixed);

    shaft.uniforms.uSun.value.copy(look.sun);
    shaft.uniforms.uLength.value = look.shaftLength ?? 0.7;
    shaft.uniforms.uThreshold.value = look.shaftThreshold ?? 0.8;
    shaft.uniforms.uMap.value = mixed.texture;
    shaft.uniforms.uFirst.value = 1;
    pass(renderer, shaft, shaftA);
    shaft.uniforms.uMap.value = shaftA.texture;
    shaft.uniforms.uFirst.value = 0;
    shaft.uniforms.uLength.value = (look.shaftLength ?? 0.7) / 24;
    pass(renderer, shaft, shaftB);

    let source = mixed;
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
    u.uMap.value = mixed.texture;
    u.uBloom.value = up[0].texture;
    u.uShafts.value = shaftB.texture;
    u.uBloomAmount.value = look.bloom;
    u.uShaftAmount.value = look.shafts;
    u.uShaftTint.value.set(...look.shaftTint);
    u.uExposure.value = look.exposure;
    u.uSaturation.value = look.saturation;
    u.uContrast.value = look.contrast;
    u.uLift.value.set(...look.lift);
    u.uFade.value = look.fade;
    u.uFrame.value = frame;
    pass(renderer, finish, null);
  }
  return { post, resize };
}
