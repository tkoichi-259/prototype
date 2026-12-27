// 第 1・2 幕: 逆光の杉の枝と雄花、突風で剥がれる花粉。単位は cm
import * as THREE from "../../../shared/lib/three/three.module.min.js";
import {
  mulberry32, smooth, lerp, track, NOISE, SPRITE_VERT, SPRITE_FRAG, SKY_VERT, PREMULTIPLIED, spriteUniforms, Accumulator,
} from "./lib.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const GOLDEN = 2.399963;
const SUN = V(0.36, 0.3, -0.88).normalize();
const WIND_SECONDS = 20;
const WIND_STEPS = 1200;
const POLLEN = 620000;

// ---- 風 -------------------------------------------------------------

// x: 風下への移動量の積分, y: 枝のしなり, z: 震えの強さ。突風の時刻はここだけで決まる
function windState(t) {
  const gust = smooth(6.9, 8.1, t) * (0.8 + 0.2 * Math.sin((t - 7) * 1.7) + 0.16 * Math.sin((t - 7) * 3.9 + 1));
  const lull = 1 - 0.45 * smooth(12.5, 15.5, t);
  const breeze = 0.1 + 0.05 * Math.sin(t * 1.15) + 0.03 * Math.sin(t * 2.3 + 1);
  const overshoot = t > 7.4 ? 0.34 * Math.exp(-(t - 7.4) * 1.1) * Math.sin((t - 7.4) * 5.2) : 0;
  return { speed: 1.1 + 8.6 * gust * lull, bend: breeze + gust * lull * 0.78 + overshoot, flutter: 0.1 + gust * lull };
}

function windTexture() {
  const data = new Float32Array(WIND_STEPS * 4);
  let drift = 0;
  for (let i = 0; i < WIND_STEPS; i++) {
    const w = windState((i / (WIND_STEPS - 1)) * WIND_SECONDS);
    drift += w.speed * WIND_SECONDS / (WIND_STEPS - 1);
    data.set([drift, w.bend, w.flutter, w.speed], i * 4);
  }
  const texture = new THREE.DataTexture(data, WIND_STEPS, 1, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = true;
  return texture;
}

const WIND = /* glsl */ `
uniform highp sampler2D uWind;
vec4 windAt(float t){
  float x=clamp(t/${WIND_SECONDS.toFixed(1)},0.0,1.0)*${(WIND_STEPS - 1).toFixed(1)}; int i=int(floor(x));
  return mix(texelFetch(uWind,ivec2(i,0),0),texelFetch(uWind,ivec2(min(i+1,${WIND_STEPS - 1}),0),0),fract(x));
}
vec3 turn(vec3 v, vec3 k, float a){ float c=cos(a), s=sin(a); return v*c+cross(k,v)*s+k*dot(k,v)*(1.0-c); }
// 支点から先を風下へ曲げる。支点から遠いほど角度が増えるので、長さを保ったまましなる
void bendAt(inout vec3 p, inout vec3 n, vec4 pivot, float reach, float stiff, float t){
  // w が負の支点は「この段では曲げない」の印
  vec3 r=p-pivot.xyz; float d=length(r); if(pivot.w<0.0||d<1e-3) return;
  vec4 w=windAt(t-(pivot.x+12.0)*0.018);
  float f=min(d/reach,1.25);
  vec3 lee=normalize(vec3(1.0,0.22,-0.18));
  vec3 ax=cross(r/d,lee); float s=length(ax);
  float a=stiff*w.y*s*f;
  float ph=pivot.w;
  a+=stiff*w.z*f*(0.10*sin(t*(7.0+ph)+ph*5.0)+0.055*sin(t*(13.0+ph*1.7)+ph*11.0));
  ax=s>1e-3?ax/s:vec3(0.0,0.0,1.0);
  p=pivot.xyz+turn(r,ax,a); n=turn(n,ax,a);
  float b=stiff*w.z*f*0.09*sin(t*(5.0+ph*0.8)+ph*7.0);
  r=p-pivot.xyz; p=pivot.xyz+turn(r,vec3(0.0,1.0,0.0),b); n=turn(n,vec3(0.0,1.0,0.0),b);
}
void sway(inout vec3 p, inout vec3 n, vec4 pivotA, vec4 pivotB, float t){
  bendAt(p,n,pivotB,4.0,0.5,t);
  bendAt(p,n,pivotA,8.0,0.42,t);
  bendAt(p,n,vec4(-20.0,4.6,-1.0,0.6),30.0,0.3,t);
}
`;

// ---- 形 -------------------------------------------------------------

// 杉の針葉: 根元が太く、先へ内側に曲がる鎌形。断面は菱形
function needleGeometry() {
  const rings = 7;
  const positions = [];
  const data = [];
  const index = [];
  for (let i = 0; i <= rings; i++) {
    const u = i / rings;
    const width = 0.05 * (1 - u ** 1.7) * (0.75 + 0.6 * Math.sin(Math.min(1, u * 2.2) * Math.PI * 0.5)) + 0.0015;
    const bow = 0.2 * Math.sin(u * Math.PI * 0.62);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      positions.push(Math.cos(a) * width, u, Math.sin(a) * width * 1.15 + bow);
      data.push(u, 0.35 + 0.65 * smooth(0, 0.5, u), 0);
    }
    if (i < rings) for (let k = 0; k < 4; k++) {
      const a = i * 4 + k;
      const b = i * 4 + ((k + 1) % 4);
      index.push(a, a + 4, b, b, a + 4, b + 4);
    }
  }
  return finishGeometry(positions, data, index);
}

// 雄花: らせんに並ぶ鱗片（小胞子葉）が重なった楕円体
function coneGeometry(segments, rings) {
  const scales = 36;
  const centers = Array.from({ length: scales }, (_, i) => ({ a: i * GOLDEN, v: (i + 0.6) / scales }));
  const positions = [];
  const data = [];
  const index = [];
  for (let i = 0; i <= rings; i++) {
    const v = i / rings;
    const profile = 0.29 * Math.sin(Math.PI * Math.min(1, 0.06 + v * 0.94)) ** 0.62 * (1.06 - 0.22 * v);
    for (let k = 0; k <= segments; k++) {
      const a = (k / segments) * Math.PI * 2;
      let best = 9;
      let tilt = 0;
      for (const c of centers) {
        let da = Math.abs(a - (c.a % (Math.PI * 2)));
        da = Math.min(da, Math.PI * 2 - da);
        const dv = v - c.v;
        const d = Math.hypot(da * Math.max(profile, 0.05) / 0.125, dv / 0.115);
        if (d < best) { best = d; tilt = dv / 0.115; }
      }
      // 鱗片は基部側が前の鱗片の下に潜り、先端側の縁が浮く
      const shield = Math.max(0, 1 - best ** 4) ** 0.6;
      const lift = shield * (0.042 + 0.03 * tilt);
      const r = Math.max(0, profile + (i === 0 || i === rings ? 0 : lift) - 0.018);
      positions.push(Math.cos(a) * r, v, Math.sin(a) * r);
      data.push(v, 0.22 + 0.78 * shield, 0.5 + 0.5 * tilt);
      if (i < rings && k < segments) {
        const p = i * (segments + 1) + k;
        index.push(p, p + segments + 1, p + 1, p + 1, p + segments + 1, p + segments + 2);
      }
    }
  }
  return finishGeometry(positions, data, index);
}

function finishGeometry(positions, data, index) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("aData", new THREE.Float32BufferAttribute(data, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

// 1 本の枝を起点・向き・長さから曲線にし、等間隔の枠（位置・接線・法線）を返す
function shootCurve(start, direction, length, droop, curlUp, steps) {
  const frames = [];
  const p = start.clone();
  const d = direction.clone().normalize();
  let normal = Math.abs(d.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0);
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    normal = normal.clone().addScaledVector(d, -normal.dot(d)).normalize();
    frames.push({ p: p.clone(), t: d.clone(), n: normal.clone(), b: d.clone().cross(normal), u });
    d.y += (-droop * (1 - u) + curlUp * u) / steps;
    d.normalize();
    p.addScaledVector(d, length / steps);
  }
  return frames;
}
const frameAt = (frames, u) => frames[Math.min(frames.length - 1, Math.round(u * (frames.length - 1)))];

function buildPlant(random) {
  const needles = [];
  const cones = [];
  const stem = { positions: [], normals: [], data: [], a: [], b: [], tint: [], index: [] };
  const jitter = (s) => (random() - 0.5) * 2 * s;

  const addStem = (frames, r0, r1, bark, pivotA, pivotB) => {
    const sides = 9;
    const base = stem.positions.length / 3;
    frames.forEach((f, i) => {
      const r = lerp(r0, r1, f.u);
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        const nn = f.n.clone().multiplyScalar(Math.cos(a)).addScaledVector(f.b, Math.sin(a));
        const q = f.p.clone().addScaledVector(nn, r);
        stem.positions.push(q.x, q.y, q.z);
        stem.normals.push(nn.x, nn.y, nn.z);
        stem.data.push(f.u, 0.75, k / sides);
        stem.a.push(...pivotA);
        stem.b.push(...pivotB);
        stem.tint.push(bark, 0, 0, 0);
        if (i < frames.length - 1 && k < sides) {
          const o = base + i * (sides + 1) + k;
          stem.index.push(o, o + 1, o + sides + 1, o + 1, o + sides + 2, o + sides + 1);
        }
      }
    });
  };

  const basis = new THREE.Matrix4();
  const place = (list, origin, along, outward, length, girth, pivotA, pivotB, tint) => {
    const y = along.clone().normalize();
    const x = y.clone().cross(outward).normalize();
    const z = x.clone().cross(y);
    basis.makeBasis(x.multiplyScalar(length * girth), y.multiplyScalar(length), z.multiplyScalar(length * girth)).setPosition(origin);
    list.push({ m: basis.toArray(), a: pivotA, b: pivotB, tint });
  };

  const addNeedles = (frames, length, from, to, size, pivotA, pivotB, dryness) => {
    const spacing = 0.04;
    const count = Math.floor((length * (to - from)) / spacing);
    for (let i = 0; i < count; i++) {
      const u = from + (to - from) * (i + random() * 0.5) / count;
      const f = frameAt(frames, u);
      const a = i * GOLDEN + jitter(0.25);
      const out = f.n.clone().multiplyScalar(Math.cos(a)).addScaledVector(f.b, Math.sin(a));
      const spread = lerp(0.95, 0.42, u) + jitter(0.12);
      const along = f.t.clone().multiplyScalar(Math.cos(spread)).addScaledVector(out, Math.sin(spread));
      const taper = Math.min(1, 0.55 + 1.6 * (1 - u)) * (0.75 + 0.25 * smooth(0, 0.2, u));
      const inward = out.clone().multiplyScalar(-1).addScaledVector(f.t, 0.6);
      place(needles, f.p, along, inward, size * taper * (0.85 + random() * 0.3), 1, pivotA, pivotB,
        [0, random(), dryness * (0.3 + 0.7 * random()), u]);
    }
  };

  const addCones = (frames, count, from, pivotA, pivotB) => {
    for (let i = 0; i < count; i++) {
      const u = from + (0.985 - from) * (i / (count - 1));
      const f = frameAt(frames, u);
      const a = i * GOLDEN + jitter(0.3);
      const out = f.n.clone().multiplyScalar(Math.cos(a)).addScaledVector(f.b, Math.sin(a));
      const open = lerp(1.05, 0.35, u ** 2) + jitter(0.12);
      const along = f.t.clone().multiplyScalar(Math.cos(open)).addScaledVector(out, Math.sin(open));
      along.y -= 0.22;
      const origin = f.p.clone().addScaledVector(out, 0.07);
      place(cones, origin, along, out, 0.62 + random() * 0.2, 0.92 + random() * 0.16, pivotA, pivotB,
        [1, random(), random(), u]);
    }
  };

  const none = [0, 0, 0, -1];
  const main = shootCurve(V(-20, 4.6, -1), V(1, 0.1, 0.05), 31, 0.62, 0.5, 90);
  // 節ごとにわずかに折れる、自然な枝の線
  main.forEach((f) => f.p.add(V(0, 0.16 * Math.sin(f.u * 23) + 0.07 * Math.sin(f.u * 51 + 1), 0.2 * Math.sin(f.u * 17 + 2))));
  addStem(main, 0.3, 0.09, 1, none, none);

  const sides = 21;
  for (let i = 0; i < sides; i++) {
    const u = 0.16 + 0.84 * (i / (sides - 1));
    const f = frameAt(main, u);
    const tip = i === sides - 1;
    const side = i % 2 ? 1 : -1;
    const dir = tip ? f.t.clone() : f.t.clone().multiplyScalar(0.62)
      .add(V(0, -0.42 + jitter(0.35), side * (0.72 + jitter(0.25))));
    const length = tip ? 5.5 : lerp(8.2, 5.2, u) * (0.85 + random() * 0.3);
    const pivotA = [f.p.x, f.p.y, f.p.z, random() * 2];
    const shoot = shootCurve(f.p, dir, length, 0.85, 1.0, 60);
    addStem(shoot, 0.1, 0.04, 0.6, pivotA, none);
    addNeedles(shoot, length, 0, 1, 1.0, pivotA, none, 0.55);
    if (random() < 0.62) addCones(shoot, 9 + Math.floor(random() * 6), 1 - 1.5 / length, pivotA, none);

    const twigs = 6 + Math.floor(random() * 3);
    for (let k = 0; k < twigs; k++) {
      const w = 0.2 + 0.66 * (k / (twigs - 1));
      const g = frameAt(shoot, w);
      const hand = k % 2 ? 1 : -1;
      const lateral = g.b.clone().multiplyScalar(hand * 0.8).addScaledVector(g.n, jitter(0.5));
      const td = g.t.clone().multiplyScalar(0.8).add(lateral).add(V(0, -0.25, 0));
      const tl = lerp(4.4, 2.3, w) * (0.8 + random() * 0.4);
      const pivotB = [g.p.x, g.p.y, g.p.z, random() * 2];
      const twig = shootCurve(g.p, td, tl, 0.75, 0.9, 40);
      addStem(twig, 0.06, 0.03, 0.2, pivotA, pivotB);
      addNeedles(twig, tl, 0.03, 1, 0.82, pivotA, pivotB, 0.75);
      if (random() < 0.6) addCones(twig, 9 + Math.floor(random() * 9), 1 - (1.2 + random() * 0.7) / tl, pivotA, pivotB);
    }
  }
  return { needles, cones, stem };
}

function instanced(geometry, items) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = geometry.index;
  for (const name of ["position", "normal", "aData"]) g.setAttribute(name, geometry.getAttribute(name));
  const add = (name, size, get) => g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(items.flatMap(get)), size));
  // 行列は 3 行ぶんだけ渡す（頂点属性の上限 16 に収める）
  add("iX", 4, ({ m }) => [m[0], m[4], m[8], m[12]]);
  add("iY", 4, ({ m }) => [m[1], m[5], m[9], m[13]]);
  add("iZ", 4, ({ m }) => [m[2], m[6], m[10], m[14]]);
  add("iPivotA", 4, ({ a }) => a);
  add("iPivotB", 4, ({ b }) => b);
  add("iTint", 4, ({ tint }) => tint);
  g.instanceCount = items.length;
  return g;
}

function stemGeometry(stem) {
  const g = new THREE.BufferGeometry();
  const add = (name, list, size) => g.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
  add("position", stem.positions, 3);
  add("normal", stem.normals, 3);
  add("aData", stem.data, 3);
  add("iPivotA", stem.a, 4);
  add("iPivotB", stem.b, 4);
  add("iTint", stem.tint, 4);
  g.setIndex(stem.index);
  return g;
}

// ---- 光 -------------------------------------------------------------

// 背景: 朝霧の向こうの杉林。大きくボケた幹と、葉の隙間から漏れる玉ボケ
const BACKDROP = /* glsl */ `
uniform vec3 uSun; uniform float uHaze;
vec3 hazeColor(vec3 d){
  float s=max(dot(d,uSun),0.0);
  vec3 base=mix(vec3(0.022,0.030,0.018),vec3(0.105,0.115,0.085),smoothstep(-0.4,0.5,d.y));
  base=mix(base,vec3(0.060,0.090,0.100),smoothstep(0.1,-0.6,d.x)*0.6);
  base+=vec3(1.0,0.50,0.13)*(0.20*pow(s,7.0)+0.55*pow(s,34.0));
  return base;
}
vec3 backdrop(vec3 d, float t){
  vec3 c=hazeColor(d);
  vec2 q=d.xy/max(-d.z,0.2);
  float s=max(dot(d,uSun),0.0);
  float trunks=0.0;
  for(int i=0;i<3;i++){
    float fi=float(i); float f=2.6+fi*2.2;
    float n=vnoise(vec3(q.x*f+fi*13.7,q.y*0.22,fi*7.1));
    trunks+=smoothstep(0.56,0.86,n)*(0.5-0.11*fi);
  }
  float leaf=fbm(vec3(q*2.3,3.0));
  c*=1.0-0.62*clamp(trunks,0.0,1.0)*(1.0-0.7*pow(s,14.0));
  c*=0.5+1.0*smoothstep(0.28,0.68,leaf);
  for(int l=0;l<3;l++){
    float fl=float(l); float scale=5.0+fl*4.2;
    vec2 g=q*scale+vec2(fl*3.7,fl*9.1); ivec2 ic=ivec2(floor(g));
    for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
      ivec3 id=ivec3(ic+ivec2(x,y),l*17+5); vec3 h=hash3i(id); vec3 k=hash3i(id+ivec3(91,37,11));
      vec2 cpos=vec2(ic+ivec2(x,y))+0.5+(h.xy-0.5)*0.9;
      // 有無と明るさは円の中心で決める。画素ごとに決めると円が途中で欠ける
      vec2 cq=(cpos-vec2(fl*3.7,fl*9.1))/scale; float s=max(dot(normalize(vec3(cq,-1.0)),uSun),0.0);
      if(k.x>0.34+0.45*pow(s,6.0)) continue;
      float rad=0.22+0.32*h.z; float dist=length(g-cpos)/rad;
      float disc=(1.0-smoothstep(0.80,1.0,dist))*(0.6+0.55*smoothstep(0.35,0.92,dist));
      float tw=0.75+0.25*sin(t*(0.6+k.y*1.5)+k.z*6.28);
      vec3 tint=mix(vec3(0.42,0.50,0.16),vec3(1.0,0.66,0.26),k.y*0.6+0.4*pow(s,3.0));
      c+=tint*disc*tw*(0.035+0.60*pow(s,9.0)+0.10*pow(s,2.5))*(0.35+0.65*k.z);
    }
  }
  float disc=smoothstep(0.99925,0.99985,dot(d,uSun));
  c+=vec3(1.0,0.80,0.50)*(26.0*disc+3.2*pow(s,420.0));
  return c*uHaze;
}
`;

const PLANT_VERT = (isInstanced) => /* glsl */ `
${NOISE}${WIND}
attribute vec3 aData; attribute vec4 iPivotA, iPivotB, iTint;
${isInstanced ? "attribute vec4 iX, iY, iZ;" : ""}
uniform float uTime; uniform mat4 uSunMatrix;
varying vec3 vWorld, vNormal2, vLocal; varying vec3 vData; varying vec4 vTint; varying vec4 vSun;
void main(){
  vec3 p, n;
  ${isInstanced
    ? "p=vec3(dot(iX,vec4(position,1.0)),dot(iY,vec4(position,1.0)),dot(iZ,vec4(position,1.0))); n=normalize(vec3(dot(iX.xyz,normal),dot(iY.xyz,normal),dot(iZ.xyz,normal)));"
    : "p=position; n=normal;"}
  vLocal=isnan(p.x)?vec3(0.0):${isInstanced ? "position" : "p"};
  sway(p,n,iPivotA,iPivotB,uTime);
  vec4 w=modelMatrix*vec4(p,1.0);
  vWorld=w.xyz; vNormal2=normalize(mat3(modelMatrix)*n); vData=aData; vTint=iTint;
  vSun=uSunMatrix*w;
  gl_Position=projectionMatrix*viewMatrix*w;
}`;

const PLANT_FRAG = /* glsl */ `
${NOISE}${BACKDROP}
varying vec3 vWorld, vNormal2, vLocal; varying vec3 vData; varying vec4 vTint; varying vec4 vSun;
uniform sampler2D uShadow; uniform vec2 uShadowJitter; uniform float uCast, uFog, uTime; uniform vec3 uEye;
void main(){
  if(uCast>0.5){ gl_FragColor=vec4(gl_FragCoord.z,0.0,0.0,1.0); return; }
  vec3 V=normalize(uEye-vWorld); vec3 N=normalize(vNormal2); if(dot(N,V)<0.0) N=-N;
  vec3 L=uSun; float kind=vTint.x;
  bool cone=kind>0.95&&vTint.y>0.0;
  vec3 albedo, through; float ao=vData.y, gloss, rough;
  float speck=vnoise(vLocal*(cone?38.0:9.0)+vTint.y*40.0);
  if(cone){
    vec3 ochre=mix(vec3(0.42,0.21,0.060),vec3(0.60,0.39,0.115),vTint.y*vTint.y);
    vec3 brown=mix(vec3(0.17,0.066,0.022),vec3(0.27,0.120,0.036),vTint.z);
    // 鱗片の先側の縁は濃い茶、隙間からは黄色い花粉がのぞく
    albedo=mix(ochre,brown,smoothstep(0.55,0.95,vData.z+0.10*(speck-0.5)));
    albedo=mix(vec3(0.62,0.40,0.07),albedo,smoothstep(0.24,0.50,vData.y));
    albedo*=0.62+0.76*speck; through=vec3(0.80,0.33,0.06)*0.42; gloss=0.5; rough=30.0; ao=mix(0.22,1.0,ao);
  } else if(vTint.w>0.0||kind<0.01&&vTint.y>0.0){
    vec3 green=mix(vec3(0.060,0.105,0.026),vec3(0.125,0.165,0.040),vTint.y);
    vec3 rust=vec3(0.23,0.125,0.040);
    albedo=mix(green,rust,vTint.z*smoothstep(0.35,1.0,vData.x)*0.75);
    albedo*=0.8+0.4*speck; through=mix(vec3(0.40,0.52,0.08),vec3(0.60,0.36,0.08),vTint.z*0.7); gloss=0.55; rough=42.0;
  } else {
    float ridge=vnoise(vec3(vWorld.x*3.0,vData.z*22.0,vWorld.z*2.0));
    albedo=mix(vec3(0.16,0.15,0.045),vec3(0.16,0.085,0.045)*(0.55+0.9*ridge),kind); through=vec3(0.03); gloss=0.12; rough=12.0; ao=0.7;
  }
  vec3 sc=vSun.xyz/vSun.w*0.5+0.5;
  float lit=uFog>0.001?0.12:1.0; // 奥の枝は影を計算せず、木立の陰にあるものとして扱う
  if(uFog<0.001&&all(greaterThan(sc.xy,vec2(0.0)))&&all(lessThan(sc.xy,vec2(1.0)))){
    float z=texture2D(uShadow,sc.xy+uShadowJitter).r;
    lit=z+0.0022<sc.z?0.0:1.0;
  }
  float nl=dot(N,L); float nv=clamp(dot(N,V),0.0,1.0);
  vec3 sun=vec3(1.0,0.70,0.38)*5.6;
  vec3 c=albedo*sun*max(nl*0.85+0.15,0.0)*lit;
  // 逆光: 薄い葉と鱗片は光を通し、輪郭が光る
  float towards=max(dot(-V,L),0.0);
  c+=through*sun*(0.20*max(-nl,0.0)+0.34*pow(towards,3.0)*pow(1.0-nv,1.6))*mix(0.12,1.0,lit)*ao;
  c+=sun*vec3(1.0,0.86,0.66)*pow(1.0-nv,4.5)*(0.05+0.30*pow(towards,3.0))*mix(0.1,1.0,lit);
  vec3 H=normalize(L+V); c+=sun*gloss*0.22*pow(max(dot(N,H),0.0),rough)*lit;
  // 空と、手前の明るい地面からの照り返し
  vec3 amb=mix(vec3(0.20,0.155,0.085),vec3(0.36,0.43,0.50),0.5+0.5*N.y);
  amb+=vec3(0.30,0.27,0.22)*pow(max(dot(N,normalize(vec3(-0.6,0.45,0.66))),0.0),1.5);
  c+=albedo*amb*ao*1.15;
  c+=vec3(0.30,0.36,0.42)*gloss*0.10*pow(1.0-nv,3.0);
  vec3 d=normalize(vWorld-uEye);
  c=mix(c,hazeColor(d)*1.1,uFog);
  gl_FragColor=vec4(c,1.0);
}`;

// ---- 花粉 -----------------------------------------------------------

function pollenGeometry(cones, random) {
  const g = new THREE.BufferGeometry();
  const origin = new Float32Array(POLLEN * 3);
  const a = new Float32Array(POLLEN * 4);
  const b = new Float32Array(POLLEN * 4);
  const seed = new Float32Array(POLLEN * 4);
  const time = new Float32Array(POLLEN * 2);
  // 房ごとに出る勢いが違うと、煙が一様な帯にならず筋になる
  const vigor = new Map();
  const bursts = [[7.35, 0.55, 0.26], [8.5, 0.6, 0.27], [9.9, 0.7, 0.2], [11.6, 0.9, 0.17], [13.3, 1.0, 0.1]];
  const gaussian = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(random() * Math.PI * 2);
  for (let i = 0; i < POLLEN; i++) {
    let cone;
    let power;
    do {
      cone = cones[Math.floor(random() * cones.length)];
      const key = `${cone.a[3]}/${cone.b[3]}`;
      if (!vigor.has(key)) vigor.set(key, 0.12 + 0.88 * random() ** 1.6);
      power = vigor.get(key);
    } while (random() > power);
    const { m } = cone;
    const y = 0.15 + random() * 0.8;
    const ang = random() * Math.PI * 2;
    const r = 0.3 * Math.sqrt(random());
    const lx = Math.cos(ang) * r;
    const lz = Math.sin(ang) * r;
    origin.set([m[0] * lx + m[4] * y + m[8] * lz + m[12], m[1] * lx + m[5] * y + m[9] * lz + m[13], m[2] * lx + m[6] * y + m[10] * lz + m[14]], i * 3);
    a.set(cone.a, i * 4);
    b.set(cone.b, i * 4);
    seed.set([random(), random(), random(), random()], i * 4);
    let birth;
    if (i < 150) birth = 2.6 + 4.4 * random() ** 0.7;
    else {
      let pick = random();
      let k = 0;
      while (k < bursts.length - 1 && pick > bursts[k][2]) pick -= bursts[k++][2];
      birth = bursts[k][0] + Math.abs(gaussian()) * bursts[k][1] + (origin[i * 3] + 12) * 0.018 + cone.tint[1] * 0.25;
    }
    time.set([birth, i < 150 ? 1 : 0], i * 2);
  }
  g.setAttribute("position", new THREE.BufferAttribute(origin, 3));
  g.setAttribute("iPivotA", new THREE.BufferAttribute(a, 4));
  g.setAttribute("iPivotB", new THREE.BufferAttribute(b, 4));
  g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
  g.setAttribute("aBirth", new THREE.BufferAttribute(time, 2));
  return g;
}

const POLLEN_VERT = /* glsl */ `
${NOISE}${WIND}${SPRITE_VERT}
attribute vec4 iPivotA, iPivotB, aSeed; attribute vec2 aBirth;
uniform float uTime; uniform vec3 uSun, uEye; varying vec4 vColor;
void main(){
  float age=uTime-aBirth.x;
  if(age<0.0){ gl_Position=vec4(2.0,2.0,2.0,1.0); gl_PointSize=1.0; vColor=vec4(0.0); vBlur=0.0; return; }
  vec3 p=position, n=vec3(0.0,1.0,0.0);
  sway(p,n,iPivotA,iPivotB,aBirth.x);
  bool early=aBirth.y>0.5;
  // 空気に乗るまでの遅れを差し引いた、風下への移動量
  float carry=windAt(uTime).x-windAt(aBirth.x).x;
  float lag=0.16+0.22*aSeed.x;
  carry*=age/(age+lag)*(0.80+0.34*aSeed.y*aSeed.y);
  vec3 q=p+vec3(carry*0.93,0.0,-carry*0.10);
  if(early){
    q=p+vec3(carry*0.35,-0.75*age-0.10*age*age,0.12*age*(aSeed.z-0.5));
    q+=0.35*smoothstep(0.0,2.0,age)*curl(p*0.6+vec3(0.0,age*0.5,aSeed.w*3.0));
  } else {
    float s=carry;
    q.y+=0.055*s+0.0045*s*s*(0.4+aSeed.z);
    // 大きい渦から順に位置をずらし、ずれた先で小さい渦を引く。煙の筋が巻き込む形になる
    vec3 flow=vec3(windAt(uTime).x*0.80,0.0,0.0);
    float g1=smoothstep(0.0,9.0,s), g2=smoothstep(0.0,5.0,s), g3=smoothstep(0.0,3.0,s);
    q+=3.4*g1*curl((q-flow)*0.17+vec3(0.0,uTime*0.10,3.0));
    q+=1.45*g2*curl((q-flow)*0.42+vec3(5.0,uTime*0.22,0.0));
    q+=0.52*g3*curl((q-flow)*1.15+vec3(0.0,uTime*0.45,9.0));
    q+=(aSeed.xyz-0.5)*(0.10+0.055*s)*aSeed.w;
  }
  bool glint=fract(aSeed.w*97.0)<0.035;
  float size=early?0.026:(glint?0.017:0.0135)*(0.7+0.7*aSeed.z);
  float k=placeSprite(q,size,early?1.5:0.9);
  vec3 d=normalize(q-uEye); float s=max(dot(d,uSun),0.0);
  float phase=0.26+0.55*pow(s,4.0)+1.0*pow(s,24.0);
  vec3 tint=mix(vec3(1.0,0.50,0.085),vec3(1.0,0.66,0.20),aSeed.y);
  float twinkle=glint?(1.0+2.6*pow(0.5+0.5*sin(uTime*(5.0+9.0*aSeed.x)+aSeed.y*40.0),6.0)):1.0;
  float fade=smoothstep(0.0,0.12,age)*exp(-max(age-3.2,0.0)*0.55);
  float alpha=early?0.95:(glint?0.9:0.62);
  float a=clamp(alpha*k*fade,0.0,1.0);
  vColor=vec4(tint*phase*twinkle*(early?1.5:1.15)*a,a*(glint?0.4:0.72));
}`;
const POLLEN_FRAG = /* glsl */ `${SPRITE_FRAG} varying vec4 vColor; void main(){ gl_FragColor=vColor*spriteShape(); }`;

// ---- 組み立て -------------------------------------------------------

export function createBranch(renderer, accumulator) {
  const plant = buildPlant(mulberry32(20270215));
  const random = mulberry32(77);
  const sprites = spriteUniforms();
  const shadow = new THREE.WebGLRenderTarget(3072, 3072, { type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const dummy = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  dummy.needsUpdate = true;

  const sunCamera = new THREE.OrthographicCamera(-17, 17, 15, -15, 1, 80);
  sunCamera.position.copy(SUN).multiplyScalar(40).add(V(-1, 0, 0));
  sunCamera.lookAt(-1, 0, 0);
  sunCamera.updateMatrixWorld();

  const shared = {
    ...sprites, uTime: { value: 0 }, uWind: { value: windTexture() }, uSun: { value: SUN }, uEye: { value: V(0, 0, 0) },
    uHaze: { value: 1 }, uShadow: { value: dummy }, uShadowJitter: { value: new THREE.Vector2() }, uCast: { value: 0 },
    uSunMatrix: { value: new THREE.Matrix4().multiplyMatrices(sunCamera.projectionMatrix, sunCamera.matrixWorldInverse) },
  };
  const plantMaterial = (isInstanced, fog) => new THREE.ShaderMaterial({
    uniforms: { ...shared, uFog: { value: fog } }, side: THREE.DoubleSide,
    vertexShader: PLANT_VERT(isInstanced), fragmentShader: PLANT_FRAG,
  });

  const scene = new THREE.Scene();
  const invViewProj = { value: accumulator.invViewProj };
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { ...shared, uInvViewProj: invViewProj }, vertexShader: SKY_VERT, depthWrite: false,
    fragmentShader: `${NOISE}${BACKDROP} varying vec3 vDir; uniform float uTime; void main(){ gl_FragColor=vec4(backdrop(normalize(vDir),uTime),1.0); }`,
  }));
  sky.renderOrder = -10;

  const heroNeedles = instanced(needleGeometry(), plant.needles);
  const heroCones = instanced(coneGeometry(44, 40), plant.cones);
  const farCones = instanced(coneGeometry(14, 14), plant.cones);
  const stems = stemGeometry(plant.stem);
  const branch = (cones, fog) => {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(heroNeedles, plantMaterial(true, fog)), new THREE.Mesh(cones, plantMaterial(true, fog)), new THREE.Mesh(stems, plantMaterial(false, fog)));
    return group;
  };
  const hero = branch(heroCones, 0);
  scene.add(hero);
  // 奥の枝は同じ形を置き直し、霞と大きなボケで距離を出す
  const behind = [
    [[-9, -9.5, -13], 0.12, 1.1, 0.42], [[6, 9, -22], 0.3, 1.2, 0.6],
  ].map(([position, turn, scale, fog]) => {
    const group = branch(farCones, fog);
    group.position.set(...position);
    group.rotation.y = turn;
    group.scale.setScalar(scale);
    return group;
  });
  scene.add(...behind);

  const pollen = new THREE.Points(pollenGeometry(plant.cones, random), new THREE.ShaderMaterial({
    uniforms: shared, vertexShader: POLLEN_VERT, fragmentShader: POLLEN_FRAG, ...PREMULTIPLIED,
  }));
  pollen.renderOrder = 10;
  scene.add(sky, pollen);
  scene.traverse((o) => { o.frustumCulled = false; });

  const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.3, 300);
  // 突風のあとは煙と一緒に風下へ動き、枝を左へ置いて煙の中へ入る
  const cx = track([[0, 5.0], [6.6, 3.6], [8.6, 5.0], [11, 10], [12.8, 14.5], [14.6, 20], [16.6, 27]]);
  const cy = track([[0, 0.0], [6.6, -0.9], [8.6, 0.6], [11, 2.0], [12.8, 3.2], [14.6, 4.4], [16.6, 5.4]]);
  const cz = track([[0, 21], [6.6, 14.5], [8.6, 25], [11, 29], [12.8, 27], [14.6, 17], [16.6, 2.0]]);
  const tx = track([[0, 4.2], [6.6, 3.8], [8.6, 5.4], [11, 11], [12.8, 15.5], [14.6, 21], [16.6, 28.5]]);
  const ty = track([[0, -0.1], [6.6, -0.6], [8.6, 1.4], [11, 3.0], [12.8, 4.2], [14.6, 5.2], [16.6, 6.4]]);
  const tz = track([[0, 0], [12.5, 0], [16.6, -14]]);
  const focusZ = track([[0, 2.6], [6.6, 1.8], [8.6, 0.5], [14, 0], [16.6, -6]]);
  const aperture = track([[0, 0.24], [6.6, 0.2], [8.6, 0.28], [12.5, 0.3], [16.6, 0.3]]);
  const lens = (t) => {
    const position = V(cx(t) + 0.06 * Math.sin(t * 0.9), cy(t) + 0.05 * Math.sin(t * 0.7 + 1), cz(t));
    return { position, target: V(tx(t), ty(t), tz(t)), fov: 30, focus: Math.max(2, position.z - focusZ(t)), aperture: aperture(t) };
  };

  return {
    sun: SUN, camera, lens,
    render(target, t, count) {
      accumulator.run(target, t, count, 0.5 / 30, camera, lens, sprites, (time, i) => {
        shared.uTime.value = time;
        shared.uEye.value.copy(camera.position);
        // 影は 4 サンプルに 1 回描き直せば、枝の動きに対して足りる
        if (i % 4 === 0) {
          shared.uCast.value = 1;
          shared.uShadow.value = dummy;
          behind.forEach((o) => { o.visible = false; });
          sky.visible = pollen.visible = false;
          renderer.setRenderTarget(shadow);
          renderer.setClearColor(0xffffff, 1);
          renderer.render(scene, sunCamera);
          renderer.setClearColor(0x000000, 1);
          behind.forEach((o) => { o.visible = true; });
          sky.visible = pollen.visible = true;
          shared.uCast.value = 0;
          shared.uShadow.value = shadow.texture;
        }
        shared.uShadowJitter.value.set(Math.cos(i * 2.4 + 0.7), Math.sin(i * 2.4 + 0.7)).multiplyScalar(Math.sqrt((i + 0.5) / count) * 0.0022);
        renderer.setRenderTarget(accumulator.sample);
        renderer.render(scene, camera);
      });
    },
  };
}
