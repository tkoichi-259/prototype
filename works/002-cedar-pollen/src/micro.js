// 第 3 幕: 花粉雲の中。直径およそ 30 μm のスギ花粉粒を、半径 1 の球として扱う
import * as THREE from "../../../shared/lib/three/three.module.min.js";
import { mulberry32, smooth, lerp, track, NOISE, SPRITE_VERT, SPRITE_FRAG, SKY_VERT, PREMULTIPLIED, spriteUniforms } from "./lib.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const SUN = V(0.46, 0.36, -0.81).normalize();
const DUST = 26000;
const FAR_GRAINS = 1500;

// 乾いた花粉のくぼみと、鉤状に曲がった突起（パピラ）を持つ球
function grainGeometry(resolution, variant) {
  const random = mulberry32(900 + variant);
  const dents = Array.from({ length: 5 }, () => ({
    d: V(random() - 0.5, random() - 0.72, random() - 0.5).normalize(), w: 0.35 + random() * 0.4, h: 0.03 + random() * 0.08,
  }));
  const waves = Array.from({ length: 6 }, () => ({ k: V(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(5), p: random() * 6.28 }));
  const hook = V(1, 0, 0.3).normalize();
  const positions = [];
  const data = [];
  const index = [];
  const point = (dir) => {
    let r = 1;
    for (const { d, w, h } of dents) r -= h * Math.exp(-((1 - dir.dot(d)) / (w * w)));
    for (const { k, p } of waves) r += 0.007 * Math.sin(k.dot(dir) + p);
    const angle = Math.acos(Math.min(1, Math.max(-1, dir.y)));
    const bump = Math.exp(-((angle / 0.175) ** 2.4));
    const foot = Math.exp(-((angle / 0.42) ** 2));
    const q = dir.clone().multiplyScalar(r + 0.02 * foot + 0.27 * bump);
    q.addScaledVector(hook, 0.14 * bump ** 2.2);
    q.y -= 0.045 * bump ** 3;
    return { q, papilla: bump };
  };
  // 立方体を膨らませた格子。緯度経度の球だと極に模様が集まる
  const n = resolution;
  const faces = [[V(0, 0, 1), V(1, 0, 0), V(0, 1, 0)], [V(0, 0, -1), V(-1, 0, 0), V(0, 1, 0)], [V(1, 0, 0), V(0, 0, -1), V(0, 1, 0)],
    [V(-1, 0, 0), V(0, 0, 1), V(0, 1, 0)], [V(0, 1, 0), V(1, 0, 0), V(0, 0, -1)], [V(0, -1, 0), V(1, 0, 0), V(0, 0, 1)]];
  const seen = new Map();
  for (const [c, u, v] of faces) {
    const ids = [];
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const a = Math.tan((i / n - 0.5) * Math.PI / 2);
      const b = Math.tan((j / n - 0.5) * Math.PI / 2);
      const dir = c.clone().addScaledVector(u, a).addScaledVector(v, b).normalize();
      const key = [dir.x, dir.y, dir.z].map((e) => Math.round(e * 1e5)).join();
      if (!seen.has(key)) {
        const { q, papilla } = point(dir);
        seen.set(key, positions.length / 3);
        positions.push(q.x, q.y, q.z);
        data.push(papilla);
      }
      ids.push(seen.get(key));
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const o = j * (n + 1) + i;
      index.push(ids[o], ids[o + 1], ids[o + n + 1], ids[o + 1], ids[o + n + 2], ids[o + n + 1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("aPapilla", new THREE.Float32BufferAttribute(data, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// GRAIN_VERT の flowPlace と同じ式。ピントを粒に合わせ続けるために JS 側でも位置が要る
const AXIS = V(0.15, 1, 0.25).normalize();
const CENTER = V(2, 0, -14);
const wobble = (seed, tau) => V(Math.sin(tau * 0.7 + seed[0] * 6.28), Math.cos(tau * 0.55 + seed[1] * 6.28), Math.sin(tau * 0.45 + seed[2] * 6.28))
  .multiplyScalar(0.28).add(V(0, 0.1 * tau, 0));
const swirl = (r, tau) => {
  const d = r.clone().addScaledVector(AXIS, -r.dot(AXIS)).length();
  return r.applyAxisAngle(AXIS, (tau * 0.17) / (1 + 0.09 * d));
};
const flow = (p, seed, t) => swirl(p.clone().sub(CENTER), t - 21).add(CENTER).add(wobble(seed, t - 21));
const unflow = (q, seed, t) => swirl(q.clone().sub(wobble(seed, t - 21)).sub(CENTER), 21 - t).add(CENTER);

const FIELD = /* glsl */ `
uniform vec3 uSun; uniform float uTime;
// 煙の中から見た光。逆光側は琥珀、反対側は深い青緑
vec3 fieldLight(vec3 d){
  float s=max(dot(d,uSun),0.0);
  vec3 c=mix(vec3(0.010,0.030,0.034),vec3(0.060,0.066,0.040),smoothstep(-0.7,0.7,d.y*0.8+d.x*0.55));
  float mist=fbm(d*2.2+vec3(uTime*0.03,0.0,1.0)); c*=0.45+1.25*mist;
  c+=vec3(1.0,0.50,0.12)*(0.055*pow(s,3.0)+0.42*pow(s,18.0)+1.6*pow(s,120.0));
  return c;
}
`;

const GRAIN_VERT = /* glsl */ `
attribute float aPapilla; attribute vec4 iPlace, iAxis, iSeed;
uniform float uTime; varying vec3 vWorld, vNormal2, vLocal; varying float vPapilla; varying vec4 vSeed; varying mat3 vToWorld;
vec3 turn(vec3 v, vec3 k, float a){ float c=cos(a), s=sin(a); return v*c+cross(k,v)*s+k*dot(k,v)*(1.0-c); }
${NOISE}
// 渦の軸のまわりを、中心ほど速く回りながら流れる
vec3 flowPlace(vec3 p, vec4 seed, float t){
  float tau=t-21.0;
  vec3 axis=normalize(vec3(0.15,1.0,0.25)); vec3 c=vec3(2.0,0.0,-14.0);
  vec3 r=p-c; float d=length(r-axis*dot(r,axis));
  r=turn(r,axis,tau*0.17/(1.0+0.09*d));
  p=c+r+vec3(0.0,0.10*tau,0.0);
  p+=vec3(sin(tau*0.7+seed.x*6.28),cos(tau*0.55+seed.y*6.28),sin(tau*0.45+seed.z*6.28))*0.28;
  return p;
}
void main(){
  float a=iAxis.w*(uTime-16.0)+iSeed.x*6.28;
  vec3 e0=turn(turn(vec3(1.0,0.0,0.0),vec3(0.0,0.0,1.0),iSeed.y*6.28),iAxis.xyz,a);
  vec3 e1=turn(turn(vec3(0.0,1.0,0.0),vec3(0.0,0.0,1.0),iSeed.y*6.28),iAxis.xyz,a);
  vToWorld=mat3(e0,e1,cross(e0,e1));
  vec3 w=flowPlace(iPlace.xyz,iSeed,uTime)+vToWorld*(position*iPlace.w);
  vWorld=w; vNormal2=vToWorld*normal; vLocal=position; vPapilla=aPapilla; vSeed=iSeed;
  gl_Position=projectionMatrix*viewMatrix*vec4(w,1.0);
}`;

const GRAIN_FRAG = /* glsl */ `
${NOISE}${FIELD}
varying vec3 vWorld, vNormal2, vLocal; varying float vPapilla; varying vec4 vSeed; varying mat3 vToWorld; uniform vec3 uEye;
// 表面に散らばる微粒（オービクル）。最も近い粒の高さと傾きを返す
vec4 orbicules(vec3 p, float fill, float seed){
  ivec3 i=ivec3(floor(p)); vec3 f=fract(p); float h=0.0; vec3 g=vec3(0.0);
  for(int z=-1;z<=1;z++) for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    ivec3 o=ivec3(x,y,z); vec3 r=hash3i(i+o+int(seed*200.0)); vec3 k=hash3i(i+o+int(seed*200.0)+31);
    if(k.x>fill) continue;
    vec3 d=f-(vec3(o)+0.15+0.7*r); float rad=0.26+0.26*k.y; float q=dot(d,d)/(rad*rad);
    if(q<1.0){ float s=sqrt(1.0-q)*rad; if(s>h){ h=s; g=-d/max(s,0.10*rad); } }
  }
  return vec4(g,h);
}
void main(){
  vec3 V=normalize(uEye-vWorld), L=uSun; float dist=length(uEye-vWorld);
  float detail=smoothstep(46.0,12.0,dist);
  vec3 N=normalize(vNormal2); vec3 n0=N;
  // 細かい粒面と、まばらに乗る大きめの粒の 2 層
  vec4 big=orbicules(vLocal*8.5,0.42,vSeed.x), fine=orbicules(vLocal*21.0,0.80,vSeed.y);
  float grit=vnoise(vLocal*46.0)*0.6+vnoise(vLocal*95.0)*0.4;
  vec3 bump=vToWorld*(big.xyz*0.75*step(0.001,big.w)+fine.xyz*0.34);
  bump-=n0*dot(bump,n0);
  N=normalize(n0+bump*detail*0.95);
  float nv=clamp(dot(N,V),0.0,1.0), fv=clamp(dot(n0,V),0.0,1.0), nl=dot(N,L);
  vec3 sun=vec3(1.0,0.72,0.40)*5.2;
  float cavity=mix(1.0,0.50+0.9*clamp(fine.w*2.2+big.w*2.0,0.0,0.75),detail);
  vec3 skin=mix(vec3(0.74,0.50,0.16),vec3(0.86,0.67,0.29),vSeed.z)*(0.80+0.35*grit);
  skin=mix(skin,vec3(0.93,0.79,0.46),step(0.001,big.w)*0.5*detail);
  skin=mix(skin,vec3(0.80,0.52,0.18),vPapilla*0.45);
  // 表の反射: 前からの青白い空の光と、回り込む陽の光
  vec3 c=skin*sun*0.30*pow(max(nl*0.72+0.28,0.0),1.4)*cavity;
  vec3 fill=normalize(vec3(-0.55,0.45,0.7));
  c+=skin*(vec3(0.80,0.72,0.58)*pow(max(dot(N,fill)*0.7+0.3,0.0),2.0)*1.15+vec3(0.16,0.10,0.04)*(0.5-0.5*N.y))*cavity;
  // 透過: 縁は薄い殻だけを通るので明るく、中央は中身の詰まった細胞質で暗い琥珀になる
  float path=2.0*fv*mix(1.0,0.35,vPapilla);
  vec3 through=exp(-path*vec3(0.95,1.35,2.6));
  float back=0.25+0.75*pow(max(dot(-V,L)*0.5+0.5,0.0),2.0);
  float side=0.45+0.55*smoothstep(-0.9,0.8,dot(n0,L));
  vec3 q=vLocal-0.32*(vSeed.xyz-0.5);
  float core=smoothstep(0.30,0.95,length(cross(q,transpose(vToWorld)*V)));
  c+=sun*vec3(1.0,0.78,0.36)*through*back*side*(0.15+0.18*core)*(0.6+0.7*grit)*cavity;
  // 半透明の殻の縁
  float rim=pow(1.0-fv,3.4);
  c+=sun*vec3(1.0,0.86,0.56)*rim*(0.03+0.50*smoothstep(-0.25,0.9,dot(n0,L)));
  c+=vec3(0.30,0.46,0.52)*rim*0.30*smoothstep(0.1,-0.8,dot(n0,L));
  // 微粒のつや
  vec3 H=normalize(L+V), H2=normalize(fill+V);
  c+=sun*0.16*pow(max(dot(N,H),0.0),38.0)+vec3(0.55,0.68,0.74)*0.20*pow(max(dot(N,H2),0.0),46.0);
  float mist=1.0-exp(-max(dist-5.0,0.0)*0.026);
  c=mix(c,fieldLight(-V)*1.15+vec3(0.030,0.026,0.012),mist);
  gl_FragColor=vec4(c,1.0);
}`;

const FLOW_SPRITE = /* glsl */ `
${NOISE}${SPRITE_VERT}
attribute vec4 aSeed; uniform float uTime; uniform vec3 uSun, uEye; varying vec4 vColor;
vec3 turn(vec3 v, vec3 k, float a){ float c=cos(a), s=sin(a); return v*c+cross(k,v)*s+k*dot(k,v)*(1.0-c); }
void main(){
  float tau=uTime-21.0; vec3 axis=normalize(vec3(0.15,1.0,0.25)); vec3 c=vec3(2.0,0.0,-14.0);
  vec3 r=position-c; float d=length(r-axis*dot(r,axis));
#ifdef DUST
  // 微粒は列になって流線をなぞり、気流の向きを見せる
  r=turn(r,axis,tau*0.30/(1.0+0.07*d)); vec3 q=c+r;
  q+=1.5*curl(q*0.16+vec3(0.0,uTime*0.08,0.0)); q+=0.45*curl(q*0.55+vec3(4.0,0.0,uTime*0.12));
  float size=0.016+0.030*aSeed.x*aSeed.x*aSeed.x; float strength=0.75;
#else
  r=turn(r,axis,tau*0.16/(1.0+0.07*d)); vec3 q=c+r; float size=0.8+0.35*aSeed.x; float strength=0.62;
#endif
  float k=placeSprite(q,size,0.9);
  vec3 v=normalize(q-uEye); float s=max(dot(v,uSun),0.0); float z=length(q-uEye);
  float glow=0.10+0.42*pow(s,3.0)+1.5*pow(s,18.0);
  float a=strength*k*exp(-z*0.017)*smoothstep(0.6,2.5,z);
#ifdef DUST
  glow*=1.6*(0.55+1.6*pow(0.5+0.5*sin(uTime*(2.0+4.0*aSeed.y)+aSeed.z*40.0),5.0));
#endif
  vColor=vec4(mix(vec3(1.0,0.54,0.13),vec3(1.0,0.74,0.32),aSeed.y)*glow*a,a*0.55);
}`;

export function createMicro(renderer, accumulator) {
  const random = mulberry32(3015);
  const sprites = spriteUniforms();
  const shared = { ...sprites, uTime: { value: 0 }, uSun: { value: SUN }, uEye: { value: V(0, 0, 0) } };
  const scene = new THREE.Scene();

  // 見せ場の粒は置き場所を決め打ちし、残りは重ならないように散らす
  // 4 つ目の値はその場所に来る時刻
  const heroes = [
    [-0.85, 0.1, -3.4, 19.3], [1.55, -0.15, -3.7, 23.4], [3.9, 2.5, -10.5, 20], [-5.6, 2.9, -10, 20], [-6.2, -2.9, -8.5, 21],
    [0.9, -4.1, -13, 21], [8.2, -0.4, -13, 21], [-4.4, 1.9, -9, 23.6], [-9.5, 0.4, -16, 21], [-3.4, -2.6, -7.5, 24],
  ];
  const seeds4 = () => [random(), random(), random(), random()];
  const grains = heroes.map(([x, y, z, at]) => {
    const seed = seeds4();
    const start = unflow(V(x, y, z), seed, at);
    return { p: [start.x, start.y, start.z, 1], seed, hero: true };
  });
  for (let guard = 0; grains.length < 150 && guard < 20000; guard++) {
    const z = -8 - random() * 62;
    const spread = 7 + -z * 0.62;
    const p = [2 + (random() - 0.5) * 2 * spread, (random() - 0.5) * 1.25 * spread, z, 0.92 + random() * 0.16];
    if (grains.every(({ p: o }) => Math.hypot(p[0] - o[0], p[1] - o[1], p[2] - o[2]) > 3.6)) {
      const seed = seeds4();
      // 渦に乗って見せ場の粒とカメラの間へ割り込むものは除く
      const clear = [17, 18, 19, 20, 21, 22, 23, 24, 25].every((t) => {
        const q = flow(V(...p), seed, t);
        return q.z < -7.5 - Math.abs(q.x) * 0.15 || Math.abs(q.x) > 9;
      });
      if (clear) grains.push({ p, seed, hero: false });
    }
  }
  const material = new THREE.ShaderMaterial({ uniforms: shared, vertexShader: GRAIN_VERT, fragmentShader: GRAIN_FRAG });
  const addGrains = (geometry, list) => {
    const g = new THREE.InstancedBufferGeometry();
    g.index = geometry.index;
    for (const name of ["position", "normal", "aPapilla"]) g.setAttribute(name, geometry.getAttribute(name));
    const add = (name, get) => g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(get)), 4));
    add("iPlace", ({ p }) => p);
    // 主役の粒は視線に近い軸で回し、突起がいつも輪郭側に見えるようにする
    add("iAxis", ({ hero }) => [
      ...(hero ? V(0.22 * (random() - 0.5), 0.3, 1) : V(random() - 0.5, random() - 0.5, random() - 0.5)).normalize().toArray(),
      (0.16 + random() * 0.16) * (random() < 0.5 ? -1 : 1),
    ]);
    add("iSeed", ({ seed }) => seed);
    g.instanceCount = list.length;
    scene.add(new THREE.Mesh(g, material));
  };
  for (let v = 0; v < 3; v++) {
    addGrains(grainGeometry(72, v), grains.filter((g, i) => g.hero && i % 3 === v));
    addGrains(grainGeometry(26, v), grains.filter((g, i) => !g.hero && i % 3 === v));
  }

  const cloud = (count, near, far, defines) => {
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const z = near - (far * random());
      const spread = 9 + Math.abs(z) * 0.75;
      positions.set([2 + (random() - 0.5) * 2 * spread, (random() - 0.5) * 1.3 * spread, z], i * 3);
      seeds.set([random(), random(), random(), random()], i * 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
    const points = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: shared, defines, vertexShader: FLOW_SPRITE, ...PREMULTIPLIED,
      fragmentShader: `${SPRITE_FRAG} varying vec4 vColor; void main(){ gl_FragColor=vColor*spriteShape(); }`,
    }));
    points.renderOrder = 10;
    scene.add(points);
  };
  cloud(FAR_GRAINS, -45, 90, {});
  cloud(DUST, 4, 46, { DUST: 1 });

  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { ...shared, uInvViewProj: { value: accumulator.invViewProj } }, vertexShader: SKY_VERT, depthWrite: false,
    fragmentShader: `${NOISE}${FIELD} varying vec3 vDir; void main(){ gl_FragColor=vec4(fieldLight(normalize(vDir)),1.0); }`,
  }));
  sky.renderOrder = -10;
  scene.add(sky);
  scene.traverse((o) => { o.frustumCulled = false; });

  const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.2, 400);
  // 距離は指数で動かす。桁の違う世界へ入る・抜ける感じは、等速の移動では出ない
  const depth = track([[15.2, 4.3], [16.4, 2.55], [18.5, 1.62], [22, 1.35], [24.6, 1.75], [25.6, 3.0], [26.8, 4.7]]);
  const sideways = track([[15.2, 0], [18.5, -0.6], [22, 0.9], [25, 0.4], [26.8, 0]]);
  const heightOf = track([[15.2, 0], [18.5, 0.5], [22, -0.3], [25, 0.3], [26.8, 1]]);
  const lens = (t) => {
    const z = Math.exp(depth(t)) - 3.6;
    const depthOf = ({ p, seed }) => z - flow(V(p[0], p[1], p[2]), seed, t).z - 0.7;
    const near = lerp(depthOf(grains[0]), depthOf(grains[1]), smooth(20.8, 22.2, t));
    const away = Math.max(1 - smooth(15.4, 17.6, t), smooth(24.4, 26, t));
    return {
      position: V(sideways(t), heightOf(t), z), target: V(0.25 + sideways(t) * 0.5, heightOf(t) * 0.4, -8), fov: 34,
      focus: Math.max(1.2, lerp(near, z + 9, away)), aperture: 0.055 + away * 0.2,
    };
  };

  return {
    sun: SUN, camera, lens,
    render(target, t, count) {
      accumulator.run(target, t, count, 0.5 / 30, camera, lens, sprites, (time) => {
        shared.uTime.value = time;
        shared.uEye.value.copy(camera.position);
        renderer.setRenderTarget(accumulator.sample);
        renderer.render(scene, camera);
      });
    },
  };
}
