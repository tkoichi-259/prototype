// 第 4・5 幕: 杉の山稜から立つ花粉の煙と、空の花粉光環。単位は m
import * as THREE from "../../../shared/lib/three/three.module.min.js";
import { mulberry32, smooth, lerp, track, NOISE, SPRITE_VERT, SPRITE_FRAG, SKY_VERT, PREMULTIPLIED, spriteUniforms } from "./lib.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const ELEVATION = 27 * Math.PI / 180;
const AZIMUTH = 9 * Math.PI / 180;
const SUN = V(Math.sin(AZIMUTH) * Math.cos(ELEVATION), Math.sin(ELEVATION), -Math.cos(AZIMUTH) * Math.cos(ELEVATION));
const GOLDEN = 2.399963;
const SOURCES = 58;
const FINE_PER_SOURCE = 7000;
const PUFFS_PER_SOURCE = 800;

// ---- 地形 -----------------------------------------------------------

const hash = (x, y) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const noise2 = (x, y) => {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const f = x - i;
  const g = y - j;
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  const v = g * g * g * (g * (g * 6 - 15) + 10);
  return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
};
const fbm2 = (x, y, octaves = 5) => {
  let a = 0.5;
  let s = 0;
  for (let o = 0; o < octaves; o++) { s += a * noise2(x, y); x = x * 2.03 + 17.3; y = y * 2.03 + 9.1; a *= 0.5; }
  return s;
};
const RIDGES = [[-190, 62, 130], [-560, 125, 190], [-1050, 225, 290], [-1850, 380, 430], [-3200, 640, 720], [-5600, 1020, 1300], [-9800, 1560, 2300]];
function height(x, z) {
  let h = 0;
  RIDGES.forEach(([rz, amp, w], k) => {
    const wander = (fbm2(x / (w * 2.6) + k * 7.7, k * 3.1, 3) - 0.45) * w * 1.3;
    const crest = 0.35 + 1.15 * fbm2(x / (w * 2.0) + k * 13.7, k * 5.3, 4);
    // 尾根から落ちる沢筋。幅は山の大きさに比例させる（一定にすると遠い山が針山になる）
    const gully = Math.abs(fbm2(x / (w * 0.95) + 40 + k * 3.7, z / (w * 1.5) + 7, 3) * 2 - 0.87);
    h += amp * crest * (0.80 + 0.36 * Math.min(1, gully * 1.8)) * Math.exp(-(((z - rz - wander) / w) ** 2));
  });
  return h + 9 * fbm2(x / 60, z / 60, 3);
}

function terrainGeometry() {
  const columns = 420;
  const rows = 620;
  const positions = new Float32Array((columns + 1) * (rows + 1) * 3);
  const index = [];
  for (let j = 0; j <= rows; j++) {
    const d = 420 * (Math.exp((j / rows) * 3.45) - 1) / (Math.E ** 0.6 - 1) * 0.72;
    const z = 330 - d;
    const half = 140 + d * 0.98;
    for (let i = 0; i <= columns; i++) {
      const x = (i / columns * 2 - 1) * half;
      positions.set([x, height(x, z), z], (j * (columns + 1) + i) * 3);
      if (i < columns && j < rows) {
        const o = j * (columns + 1) + i;
        index.push(o, o + 1, o + columns + 1, o + 1, o + columns + 2, o + columns + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// 杉: 円錐形の樹冠を、垂れて先が上がる枝と、その先の細い葉束で組む。高さ 1
function treeGeometry(branches, blades, thickness, seed) {
  const random = mulberry32(seed);
  const positions = [];
  const normals = [];
  const data = [];
  const push = (p, n, outer) => {
    positions.push(p.x, p.y, p.z);
    normals.push(n.x, n.y, n.z);
    data.push(p.y, outer);
  };
  const radiusAt = (u) => 0.19 * (1 - u) ** 0.78 * smooth(0.02, 0.2, u) + 0.004;
  for (let i = 0; i < branches; i++) {
    const u = 0.1 + 0.89 * ((i + random() * 0.8) / branches) ** 1.06;
    const a = i * GOLDEN + random() * 0.5;
    const reach = radiusAt(u) * (0.72 + 0.5 * random());
    const out = V(Math.cos(a), 0, Math.sin(a));
    for (let k = 0; k < blades; k++) {
      const s = ((k + 0.6) / blades) ** 0.8;
      const base = out.clone().multiplyScalar(reach * s).add(V(0, u - 0.045 * s + 0.035 * s * s, 0));
      const dir = out.clone().multiplyScalar(0.8).add(V((random() - 0.5) * 1.5, (random() - 0.35) * 1.0, (random() - 0.5) * 1.5)).normalize();
      const length = (0.022 + 0.026 * random()) * thickness * (0.5 + 0.7 * (1 - u));
      const side = dir.clone().cross(V(random() - 0.5, random() - 0.5, random() - 0.5)).normalize().multiplyScalar(length * 0.30);
      const n = out.clone().multiplyScalar(0.75).add(V(0, 0.45, 0)).addScaledVector(dir, 0.6).normalize();
      push(base.clone().add(side), n, s * 0.75);
      push(base.clone().sub(side), n, s * 0.75);
      push(base.clone().addScaledVector(dir, length), n, Math.min(1, s + 0.2));
    }
  }
  // 芯。葉束の隙間から向こうが透けるのを防ぐ
  const sides = 7;
  for (let k = 0; k < sides; k++) for (let j = 0; j < 4; j++) {
    const ring = (jj, kk) => {
      const u = [0, 0.18, 0.5, 0.8, 0.985][jj];
      const a = (kk / sides) * Math.PI * 2;
      const r = jj === 0 ? 0.018 : radiusAt(u) * 0.62;
      return V(Math.cos(a) * r, u, Math.sin(a) * r);
    };
    const [a, b, c, d] = [ring(j, k), ring(j, k + 1), ring(j + 1, k), ring(j + 1, k + 1)];
    for (const p of [a, c, b, b, c, d]) push(p, V(p.x, 0.02, p.z).normalize(), 0.12);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute("aData", new THREE.Float32BufferAttribute(data, 2));
  return g;
}

// ---- 光環 -----------------------------------------------------------

// 直径 30 μm の粒による円形開口の回折（エアリーの式）を波長ごとに足し、角度 → 色の表にする
function coronaTexture() {
  const size = 512;
  const maxAngle = 7 * Math.PI / 180;
  const j1 = (x) => {
    let s = 0;
    for (let i = 0; i < 48; i++) { const a = ((i + 0.5) / 48) * Math.PI; s += Math.cos(a - x * Math.sin(a)); }
    return s / 48;
  };
  const lobe = (l, mean, a, b) => Math.exp(-0.5 * ((l - mean) / (l < mean ? a : b)) ** 2);
  const data = new Float32Array(size * 4);
  let peak = 0;
  for (let i = 0; i < size; i++) {
    const theta = ((i + 0.5) / size) * maxAngle;
    let X = 0, Y = 0, Z = 0;
    for (let l = 400; l <= 700; l += 6) for (const [d, w] of [[28.4, 0.5], [30, 1], [31.6, 0.5]]) {
      const x = Math.PI * d * 1000 * Math.sin(theta) / l;
      const e = w * (2 * j1(x) / x) ** 2 * (550 / l) ** 2;
      X += e * (1.056 * lobe(l, 599.8, 37.9, 31) + 0.362 * lobe(l, 442, 16, 26.7) - 0.065 * lobe(l, 501.1, 20.4, 26.2));
      Y += e * (0.821 * lobe(l, 568.8, 46.9, 40.5) + 0.286 * lobe(l, 530.9, 16.3, 31.1));
      Z += e * (1.217 * lobe(l, 437, 11.8, 36) + 0.681 * lobe(l, 459, 26, 13.8));
    }
    // 外側の輪は中心より桁違いに暗い。角度の 3 乗で落ちるぶんを戻して、輪が見える階調に収める
    const lift = (theta / 0.02) ** 2.7 / (1 + (theta / 0.055) ** 3);
    const rgb = [3.241 * X - 1.537 * Y - 0.499 * Z, -0.969 * X + 1.876 * Y + 0.042 * Z, 0.056 * X - 0.204 * Y + 1.057 * Z].map((c) => Math.max(0, c * lift));
    data.set([...rgb, 1], i * 4);
    peak = Math.max(peak, ...rgb);
  }
  for (let i = 0; i < data.length; i++) if (i % 4 !== 3) data[i] /= peak;
  const texture = new THREE.DataTexture(data, size, 1, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = true;
  return texture;
}

const AIR = /* glsl */ `
uniform vec3 uSun; uniform float uTime;
vec3 skyBase(vec3 d){
  float s=max(dot(d,uSun),0.0); float h=max(d.y,0.0);
  vec3 c=mix(vec3(0.50,0.585,0.62),vec3(0.085,0.205,0.46),1.0-exp(-h*3.6));
  c=mix(c,vec3(0.74,0.66,0.46),0.62*exp(-h*9.0));
  c+=vec3(1.0,0.80,0.50)*(0.13*pow(s,5.0)+0.20*pow(s,36.0));
  return c;
}
vec3 aerial(vec3 c, vec3 world, vec3 eye){
  vec3 v=world-eye; float d=length(v); vec3 dir=v/d;
  float mist=exp(-max(world.y-20.0,0.0)*0.006);
  float f=1.0-exp(-d*(0.00020+0.00016*mist));
  vec3 air=skyBase(normalize(vec3(dir.x,max(dir.y,0.0)*0.5+0.015,dir.z)));
  return mix(c,air*0.90,f);
}
float patchTint(vec2 p){ return vnoise(vec3(p*0.0052,1.0))*0.65+vnoise(vec3(p*0.019,4.0))*0.35; }
float cloudShade(vec2 p){ return 0.40+0.60*smoothstep(0.36,0.58,fbm(vec3(p*0.0011+vec2(-uTime*0.011,0.0),2.0))); }
vec3 canopy(float patchy, float hue){
  // 雄花を付けた林は、春先に緑から赤茶へ寄る
  vec3 green=mix(vec3(0.030,0.058,0.024),vec3(0.060,0.088,0.028),hue);
  vec3 rust=mix(vec3(0.125,0.084,0.028),vec3(0.165,0.118,0.034),hue);
  return mix(green,rust,smoothstep(0.44,0.74,patchy)*0.66);
}
`;

const SKY_FRAG = /* glsl */ `
${NOISE}${AIR}
varying vec3 vDir; uniform sampler2D uCorona; uniform float uCoronaAmount;
void main(){
  vec3 d=normalize(vDir); vec3 c=skyBase(d); float s=max(dot(d,uSun),0.0);
  if(d.y>0.0){
    vec2 q=d.xz/(d.y+0.16);
    vec3 p=vec3(q.x*1.1-uTime*0.012,q.y*2.3,uTime*0.008);
    p.xy+=0.55*vec2(fbm(p+3.0),fbm(p+9.0));
    float wisps=smoothstep(0.50,0.82,fbm(p*1.5));
    vec3 lit=vec3(0.92,0.90,0.86)*(0.72+0.5*pow(s,6.0));
    c=mix(c,lit,wisps*0.42*smoothstep(0.0,0.14,d.y));
  }
  float angle=acos(clamp(dot(d,uSun),-1.0,1.0));
  // 実寸の光環は半径 2 度ほどで画面では小さいため、角度だけ 2.6 倍に広げている
  float x=degrees(angle)/7.0/2.6;
  if(x<1.0){
    vec3 ring=texture2D(uCorona,vec2(x,0.5)).rgb;
    float veil=0.82+0.36*vnoise(vec3(d.xy*26.0+vec2(uTime*0.10,0.0),uTime*0.1));
    c+=ring*uCoronaAmount*veil*smoothstep(1.0,0.72,x);
  }
  float disc=1.0-smoothstep(0.0058,0.0076,angle);
  c+=vec3(1.0,0.90,0.70)*(24.0*disc+1.5*exp(-angle*95.0)+0.20*exp(-angle*17.0));
  gl_FragColor=vec4(c,1.0);
}`;

const TERRAIN_MATERIAL = {
  vertexShader: "varying vec3 vWorld, vNormal2; void main(){ vWorld=position; vNormal2=normal; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0); }",
  fragmentShader: /* glsl */ `
    ${NOISE}${AIR}
    varying vec3 vWorld, vNormal2; uniform vec3 uEye;
    void main(){
      float d=length(vWorld-uEye); vec3 N=normalize(vNormal2);
      // 遠くは木を置かず、樹冠の凹凸を法線の揺れで代える
      float far=smoothstep(1800.0,3000.0,d); float f=mix(0.16,0.045,smoothstep(2500.0,7000.0,d));
      vec3 q=vec3(vWorld.x*f,vWorld.y*f*0.6,vWorld.z*f);
      vec3 bump=vec3(vnoise(q),vnoise(q+31.0),vnoise(q+57.0))-0.5;
      N=normalize(N+bump*1.5*far);
      float patchy=patchTint(vWorld.xz);
      vec3 albedo=mix(vec3(0.030,0.026,0.014),canopy(patchy,vnoise(q*0.7+9.0))*0.80,far);
      float nl=max(dot(N,uSun)*0.75+0.25,0.0);
      vec3 c=albedo*(vec3(1.0,0.84,0.58)*4.2*nl*cloudShade(vWorld.xz)+vec3(0.34,0.44,0.58)*(0.6+0.4*N.y));
      gl_FragColor=vec4(aerial(c,vWorld,uEye),1.0);
    }`,
};

const TREE_VERT = /* glsl */ `
${NOISE}${AIR}
attribute vec2 aData; attribute vec4 iPlace, iTint;
varying vec3 vWorld, vNormal2; varying vec2 vData; varying vec2 vHue;
void main(){
  float a=iTint.x*6.2832; mat2 r=mat2(cos(a),sin(a),-sin(a),cos(a));
  vec3 p=position; p.xz=r*p.xz*iTint.w; vec3 n=normal; n.xz=r*n.xz;
  float u=aData.x;
  // 林を渡る風。波が通るたびに梢が順にしなる
  float wave=vnoise(vec3(iPlace.x*0.012-uTime*0.62,iPlace.z*0.012,uTime*0.12));
  p.x+=u*u*(0.010+0.060*wave+0.010*sin(uTime*(2.0+iTint.y)+iTint.x*30.0));
  p.xz+=u*0.003*vec2(sin(uTime*4.1+u*40.0+a),cos(uTime*3.7+u*33.0+a));
  vWorld=iPlace.xyz+p*iPlace.w; vNormal2=n; vData=aData; vHue=vec2(iTint.y,patchTint(iPlace.xz)*0.62+iTint.z*0.38);
  gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.0);
}`;
const TREE_FRAG = /* glsl */ `
${NOISE}${AIR}
varying vec3 vWorld, vNormal2; varying vec2 vData; varying vec2 vHue; uniform vec3 uEye;
void main(){
  vec3 N=normalize(vNormal2), V=normalize(uEye-vWorld);
  vec3 albedo=canopy(vHue.y+0.12*vData.y*smoothstep(0.3,0.9,vData.x),vHue.x);
  float ao=mix(0.10,1.0,vData.y*vData.y)*mix(0.20,1.0,smoothstep(0.05,0.75,vData.x));
  float shade=cloudShade(vWorld.xz); float nl=dot(N,uSun);
  vec3 sun=vec3(1.0,0.82,0.54)*4.6*shade;
  vec3 c=albedo*sun*max(nl*0.7+0.3,0.0)*ao;
  float towards=max(dot(-V,uSun),0.0);
  c+=albedo*vec3(1.5,1.35,0.55)*sun*(0.18*max(-nl,0.0)+0.55*pow(towards,4.0))*ao*vData.y;
  c+=albedo*vec3(0.40,0.54,0.74)*(0.55+0.45*N.y)*ao*1.5;
  gl_FragColor=vec4(aerial(c,vWorld,uEye),1.0);
}`;

const PLUME_VERT = /* glsl */ `
${NOISE}${AIR}${SPRITE_VERT}
attribute vec4 aSource, aSeed; attribute float aRandom; uniform vec3 uEye; varying vec4 vColor; varying vec3 vNoise;
void main(){
  float scale=aSource.w;
  float life=20.0+12.0*aSeed.w;
  float age=mod(uTime+aSeed.x*life+aRandom*50.0,life); float birth=uTime-age; float k=age/life;
  // 風の息に合わせて、出る量が林ごとに脈打つ
  float id=aSource.x*0.013+aSource.z*0.007;
  float pulse=pow(0.5+0.5*sin(birth*0.75+id*9.0),2.0)*0.85+0.15;
  float a=aSeed.y*6.2832; float rad=sqrt(aSeed.z)*30.0*scale;
  vec3 q=aSource.xyz+vec3(cos(a)*rad*1.5,(aRandom-0.6)*5.0,sin(a)*rad*0.55);
  float speed=7.6*(0.75+0.5*aRandom);
  vec3 drift=vec3(speed*age,0.0,-speed*0.22*age)*scale;
  float rise=(30.0*(1.0-exp(-age*0.38))+2.6*age)*(0.45+0.8*aSeed.y)*scale;
  vec3 base=q+drift; vec3 flow=vec3(uTime*7.0*scale,0.0,0.0);
  q=base+vec3(0.0,rise,0.0);
  float g=smoothstep(0.0,7.0,age);
  q+=scale*(30.0*g)*curl((q-flow)/(95.0*scale)+vec3(0.0,uTime*0.05,id))*vec3(0.85,1.0,0.85);
  q+=scale*(12.0*g+1.5)*curl((q-flow)/(33.0*scale)+vec3(id,uTime*0.10,0.0));
  q+=scale*(4.5*g+0.5)*curl((q-flow)/(11.0*scale)+vec3(0.0,id,uTime*0.18));
  vec3 v=normalize(q-uEye); float s=max(dot(v,uSun),0.0);
  float fade=smoothstep(0.0,0.10,k)*pow(1.0-k,1.2)*pulse;
#ifdef PUFF
  float size=scale*mix(6.5,22.0,pow(k,0.75))*(0.7+0.6*aRandom); float alpha=mix(0.052,0.030,smoothstep(0.0,0.5,k));
#else
  float size=scale*(0.12+0.15*aRandom); float alpha=0.42;
#endif
  float cover=placeSprite(q,size,0.75);
  float close=smoothstep(4.0,40.0,length(q-uEye)); // カメラに触れる大きな煙の板を消す
  float al=clamp(alpha*fade*cover*close,0.0,1.0);
  vec3 tint=mix(vec3(0.80,0.52,0.120),vec3(0.90,0.74,0.36),smoothstep(0.0,0.6,k)+0.25*(aRandom-0.5));
  vec3 light=vec3(1.0,0.86,0.60)*(0.66+0.55*pow(s,3.0)+1.3*pow(s,20.0))*mix(0.72,1.0,cloudShade(q.xz))+vec3(0.16,0.20,0.26);
  vColor=vec4(aerial(tint*light,q,uEye)*al,al*0.92); vNoise=vec3(aSeed.xy*50.0,age*0.35);
}`;

// カメラのまわりを漂う近景の花粉。箱の端で反対側へ回り込ませ、いつ見ても同じ密度にする
const DRIFT_VERT = /* glsl */ `
${NOISE}${AIR}${SPRITE_VERT}
attribute vec4 aSeed; uniform vec3 uEye; uniform float uDrift; varying vec4 vColor;
void main(){
  vec3 box=vec3(90.0,60.0,90.0);
  vec3 q=position*box+vec3(uTime*2.6,uTime*0.35,-uTime*0.6)*(0.7+0.6*aSeed.x);
  q=mod(q-uEye+box*0.5,box)-box*0.5; float edge=1.0-smoothstep(0.36,0.5,max(max(abs(q.x)/box.x,abs(q.y)/box.y),abs(q.z)/box.z));
  q+=uEye+1.6*curl(position*7.0+vec3(uTime*0.16,uTime*0.05,0.0))+0.5*curl(position*23.0+vec3(0.0,uTime*0.3,0.0));
  float cover=placeSprite(q,0.014+0.030*aSeed.y*aSeed.y*aSeed.y,0.9);
  vec3 v=normalize(q-uEye); float s=max(dot(v,uSun),0.0);
  float glint=0.45+2.4*pow(0.5+0.5*sin(uTime*(1.6+3.5*aSeed.z)+aSeed.w*40.0),8.0);
  float a=clamp(cover*edge*uDrift*smoothstep(0.8,4.0,length(q-uEye)),0.0,1.0);
  vColor=vec4(mix(vec3(1.0,0.72,0.24),vec3(1.0,0.86,0.52),aSeed.x)*(0.55+0.8*pow(s,3.0)+3.0*pow(s,20.0))*glint*a,a*0.5);
}`;

// ---- 組み立て -------------------------------------------------------

export function createRidge(renderer, accumulator) {
  const random = mulberry32(415);
  const sprites = spriteUniforms();
  const shared = {
    ...sprites, uTime: { value: 0 }, uSun: { value: SUN }, uEye: { value: V(0, 0, 0) },
    uCorona: { value: coronaTexture() }, uCoronaAmount: { value: 0 }, uDrift: { value: 0 },
  };
  const scene = new THREE.Scene();

  // カメラは梢のすぐ上から、指数的に加速・減速しながら後ろ上方へ引く
  const start = V(6, height(6, -128) + 31, -118);
  const end = V(0, 205, 250);
  const pull = (t) => { const p = smooth(25.2, 35.4, t); return p * 0.55 + 0.45 * p * p; };
  const pathPoint = (p) => V(lerp(start.x, end.x, p) + 26 * Math.sin(p * Math.PI), lerp(start.y, end.y, p ** 0.85), lerp(start.z, end.z, p));
  const pitch = track([[25.5, -0.10], [30, -0.115], [33.8, -0.075], [37.6, ELEVATION + 0.012], [40, ELEVATION + 0.02]]);
  const yaw = track([[25.5, -0.06], [33.5, 0.0], [37.8, AZIMUTH - 0.02], [40, AZIMUTH]]);
  const fov = track([[25.5, 44], [33.8, 42], [38, 33], [40, 32]]);
  const lens = (t) => {
    const position = pathPoint(pull(t));
    position.y += 0.35 * Math.sin(t * 0.9);
    const a = pitch(t);
    const b = yaw(t);
    return {
      position, target: position.clone().add(V(Math.sin(b) * Math.cos(a), Math.sin(a), -Math.cos(b) * Math.cos(a))),
      fov: fov(t), focus: 260, aperture: lerp(0.10, 0.15, smooth(33.5, 37, t)),
    };
  };
  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.6, 20000);

  const route = Array.from({ length: 9 }, (_, i) => pathPoint(i / 8));
  const distanceToRoute = (x, y, z) => Math.min(...route.map((p) => Math.hypot(p.x - x, p.y - y, p.z - z)));

  scene.add(new THREE.Mesh(terrainGeometry(), new THREE.ShaderMaterial({ uniforms: shared, ...TERRAIN_MATERIAL })));

  const lods = [[], [], []];
  const plant = (x, z, size, d) => {
    const w = 0.92 + random() * 0.32;
    lods[d < 210 ? 0 : d < 700 ? 1 : 2].push({ place: [x, height(x, z) - 0.8, z, size], tint: [random(), random(), random(), w * Math.max(1, d / 1100)] });
  };
  for (let z = 235; z > -3300;) {
    const depth = 250 - z;
    const spacing = Math.max(5.0, depth * 0.0072);
    const half = 60 + depth * 0.86;
    for (let x = -half; x < half; x += spacing) {
      const px = x + (random() - 0.5) * spacing * 0.95;
      const pz = z + (random() - 0.5) * spacing * 0.95;
      const y = height(px, pz);
      const size = (14 + random() * 13) * (0.86 + 0.28 * noise2(px / 45, pz / 45));
      const d = distanceToRoute(px, y + size * 0.7, pz);
      // カメラの通り道は若い木にして梢を下げる。抜くと林に穴が見える
      if (d > 9) plant(px, pz, size * lerp(0.6, 1, smooth(14, 40, d)), d);
    }
    z -= spacing * 0.92;
  }
  const treeMaterial = new THREE.ShaderMaterial({ uniforms: shared, vertexShader: TREE_VERT, fragmentShader: TREE_FRAG, side: THREE.DoubleSide });
  [treeGeometry(230, 16, 1, 1), treeGeometry(60, 6, 2.1, 2), treeGeometry(18, 3, 3.6, 3)].forEach((geometry, i) => {
    const g = new THREE.InstancedBufferGeometry();
    for (const name of ["position", "normal", "aData"]) g.setAttribute(name, geometry.getAttribute(name));
    g.setAttribute("iPlace", new THREE.InstancedBufferAttribute(new Float32Array(lods[i].flatMap((e) => e.place)), 4));
    g.setAttribute("iTint", new THREE.InstancedBufferAttribute(new Float32Array(lods[i].flatMap((e) => e.tint)), 4));
    g.instanceCount = lods[i].length;
    scene.add(new THREE.Mesh(g, treeMaterial));
  });

  // 煙の出どころ。最初のいくつかは幕開けの画面に収まる位置に決め打ちする
  const sources = [[-22, -196, 0.55], [30, -214, 0.6], [-70, -230, 0.7], [84, -250, 0.7]].map(([x, z, s]) => [x, height(x, z) + 19, z, s]);
  while (sources.length < SOURCES) {
    const depth = 330 + 3600 * random() ** 1.7;
    const z = 250 - depth;
    const x = (random() - 0.62) * depth * 1.45;
    const here = height(x, z);
    const scale = Math.min(3.4, 0.55 + depth / 1050);
    const crest = here - 0.5 * (height(x, z + 70 * scale) + height(x, z - 70 * scale));
    const apart = sources.every((o) => Math.hypot(o[0] - x, (o[2] - z) * 1.4) > 120 * scale);
    if (crest > 5 * scale && apart) sources.push([x, here + 17, z, scale]);
    else if (random() < 0.004) sources.push([x, here + 17, z, scale]);
  }
  const plume = (perSource, defines, fragmentShader, order) => {
    const count = perSource * SOURCES;
    const source = new Float32Array(count * 4);
    const seed = new Float32Array(count * 4);
    const extra = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      source.set(sources[i % SOURCES], i * 4);
      seed.set([random(), random(), random(), random()], i * 4);
      extra[i] = random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute("aSource", new THREE.BufferAttribute(source, 4));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
    g.setAttribute("aRandom", new THREE.BufferAttribute(extra, 1));
    const points = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: shared, defines, vertexShader: PLUME_VERT, fragmentShader, ...PREMULTIPLIED }));
    points.renderOrder = order;
    scene.add(points);
  };
  plume(PUFFS_PER_SOURCE, { PUFF: 1 }, `${NOISE}${SPRITE_FRAG} varying vec4 vColor; varying vec3 vNoise;
    void main(){ float n=vnoise(vec3(gl_PointCoord*3.2+vNoise.xy,vNoise.z)); gl_FragColor=vColor*spriteShape()*(0.35+1.3*n); }`, 10);
  plume(FINE_PER_SOURCE, {}, `${SPRITE_FRAG} varying vec4 vColor; void main(){ gl_FragColor=vColor*spriteShape(); }`, 11);

  const near = 30000;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(near * 3).map(() => random()), 3));
  g.setAttribute("aSeed", new THREE.BufferAttribute(new Float32Array(near * 4).map(() => random()), 4));
  const drift = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: shared, vertexShader: DRIFT_VERT, ...PREMULTIPLIED,
    fragmentShader: `${SPRITE_FRAG} varying vec4 vColor; void main(){ gl_FragColor=vColor*spriteShape(); }`,
  }));
  drift.renderOrder = 12;

  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { ...shared, uInvViewProj: { value: accumulator.invViewProj } }, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, depthWrite: false,
  }));
  sky.renderOrder = -10;
  scene.add(sky, drift);
  scene.traverse((o) => { o.frustumCulled = false; });

  return {
    sun: SUN, camera, lens,
    render(target, t, count) {
      accumulator.run(target, t, count, 0.5 / 30, camera, lens, sprites, (time) => {
        shared.uTime.value = time;
        shared.uEye.value.copy(camera.position);
        shared.uCoronaAmount.value = 0.05 + 0.42 * smooth(34.8, 37.6, time);
        shared.uDrift.value = 0.35 + 0.65 * smooth(33.5, 36.5, time);
        renderer.setRenderTarget(accumulator.sample);
        renderer.render(scene, camera);
      });
    },
  };
}
