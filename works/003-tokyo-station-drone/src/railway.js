// 高架の線路・ホーム・架線と、列車
import * as THREE from "../../../shared/lib/three/three.module.min.js";
import { CAR, DECK, DECK_Z, GANTRIES, PLATFORMS, TRACKS, trainHead } from "./layout.js";
import { AIR, HASH, PBR, Builder, BUILDER_VERT, BUILDER_VARYINGS, Sprites } from "./kit.js";
import { surfaceGlsl } from "./textures.js";

const [BALLAST, PLATFORM, ROOF, STEEL, TUBE, WALL, SIGN] = Array.from({ length: 7 }, (_, i) => i);
const FLOOR = DECK + 1.1;
const f = (x) => x.toFixed(2);

function structure() {
  const b = new Builder();
  b.box(-900, 900, 0, DECK, ...DECK_Z, BALLAST);
  for (const z of DECK_Z) b.box(-900, 900, DECK, DECK + 1.1, z - 0.15, z + 0.15, WALL);
  for (const { z, half, x } of PLATFORMS) {
    b.box(-x, x, DECK, FLOOR, z - half, z + half, PLATFORM);
    // 屋根は中央が低い、翼を広げた形
    for (const s of [-1, 1]) {
      b.quad([-x, 12.35, z], [x, 12.35, z], [x, 13.05, z + s * half], [-x, 13.05, z + s * half], ROOF);
      b.quad([-x, 12.55, z], [x, 12.55, z], [x, 13.25, z + s * half], [-x, 13.25, z + s * half], ROOF);
      b.box(-x, x, 13.0, 13.3, z + s * half - 0.06, z + s * half + 0.06, STEEL);
      for (let k = -x + 1.2; k < x; k += 5) b.box(k, k + 3.4, 12.28, 12.36, z + s * 1.7 - 0.09, z + s * 1.7 + 0.09, TUBE);
    }
    for (let k = -x + 6; k < x; k += 12) {
      b.box(k - 0.13, k + 0.13, FLOOR, 12.4, z - 0.13, z + 0.13, STEEL);
      if (Math.round(k / 12) % 3 === 0) b.box(k + 3, k + 6.6, 11.1, 11.75, z - 0.08, z + 0.08, SIGN);
      if (Math.round(k / 12) % 4 === 1) b.box(k + 4, k + 5.2, FLOOR, FLOOR + 1.85, z - 0.45, z + 0.45, SIGN);
    }
  }
  for (const x of GANTRIES) {
    for (const y of [15.45, 16.35]) b.box(x - 0.09, x + 0.09, y, y + 0.16, ...DECK_Z, STEEL);
    for (let z = DECK_Z[0]; z < DECK_Z[1] - 2; z += 2.4) {
      b.quad([x, 15.5, z], [x, 15.62, z], [x, 16.45, z + 1.2], [x, 16.33, z + 1.2], STEEL);
      b.quad([x, 16.33, z + 1.2], [x, 16.45, z + 1.2], [x, 15.62, z + 2.4], [x, 15.5, z + 2.4], STEEL);
    }
    for (const { z } of PLATFORMS) b.box(x - 0.16, x + 0.16, DECK, 16.5, z - 0.16, z + 0.16, STEEL);
  }
  for (const { z, kind } of TRACKS) {
    if (!kind) continue;
    for (const [y, r] of [[12.8, 0.012], [14.1, 0.016]]) b.box(-900, 900, y - r, y + r, z - r, z + r, STEEL);
    for (const x of GANTRIES) b.box(x - 0.04, x + 0.04, 12.9, 15.5, z - 0.04, z + 0.04, STEEL);
  }
  return b.build();
}

const FRAG = /* glsl */ `
${BUILDER_VARYINGS}
${AIR}
${HASH}
${PBR}
${surfaceGlsl("asphalt", "stone")}
const vec3 TUBES=vec3(0.90,0.96,1.0);
// ホームの蛍光灯が周りへこぼす光
float spill(vec3 p){
  float e=0.0;
  float z[${PLATFORMS.length}]=float[](${PLATFORMS.map((p) => f(p.z)).join(",")});
  float x[${PLATFORMS.length}]=float[](${PLATFORMS.map((p) => f(p.x)).join(",")});
  for(int i=0;i<${PLATFORMS.length};i++){ float d=max(abs(p.z-z[i])-2.0,0.0); e+=1.0/(1.0+d*d*0.09)*smoothstep(x[i]+14.0,x[i]-4.0,abs(p.x)); }
  return e*smoothstep(13.6,11.6,p.y);
}
void main(){
  int mat=int(vMat+0.5); vec3 p=vWorld, n=normalize(vNormal2), V=normalize(cameraPosition-p); if(dot(n,V)<0.0) n=-n;
  float e=spill(p); vec3 c;
  if(mat==4) c=TUBES*mix(0.7,2.4,hash(vec3(floor(p.x/20.0),floor(p.z),5.0)).x);
  else if(mat==6){
    float t=step(p.y,11.0); vec3 h=hash(vec3(floor(p.x/12.0),floor(p.z),2.0));
    c=t>0.5?mix(vec3(0.25,0.5,1.0),vec3(1.0,0.45,0.3),step(0.5,h.x))*1.1:vec3(0.85,0.93,1.0)*0.9;
    c*=1.0-0.85*(stripe(p.x*1.6,0.25)*stripe(p.y*4.0,0.5));
  } else {
    vec3 a=vec3(0.16,0.17,0.18); float tile=0.0;
    if(mat==0){
      // 砕石。舗装の骨材の絵を大きく伸ばして使い、鉄粉で赤茶けさせる
      Surface g=asphaltAt(p.xz*0.24); vec4 rust=texture2D(uNoise,p.xz*vec2(0.012,0.11));
      a=g.albedo*mix(vec3(1.9,1.75,1.6),vec3(2.0,1.35,0.95),smoothstep(0.35,0.6,rust.y))*mix(0.35,1.0,g.ao); vec3 gn=normalize(vec3(g.n.x*1.6,1.0,g.n.y*1.6));
      float shade=1.0, worn=smoothstep(0.42,0.62,rust.x);
      { float w[${PLATFORMS.length}]=float[](${PLATFORMS.map((q) => f(q.z)).join(",")}); for(int i=0;i<${PLATFORMS.length};i++) shade*=1.0-0.65*exp(-max(abs(p.z-w[i])-3.6,0.0)*1.6); }
      float rail=0.0, bed=0.0;
      float z[${TRACKS.length}]=float[](${TRACKS.map((t) => f(t.z)).join(",")});
      for(int i=0;i<${TRACKS.length};i++){ float d=abs(p.z-z[i]), w=fwidth(p.z)+0.001; rail=max(rail,1.0-smoothstep(0.05,0.05+w,abs(d-0.72))); bed=max(bed,1.0-smoothstep(1.25,1.25+w,d)); }
      a=mix(a,vec3(0.20,0.19,0.175)*(0.55+0.9*rust.w),bed*stripe(p.x/0.62,0.40)*0.85); a*=1.0-0.45*bed*(1.0-stripe(p.x/0.62,0.55));
      a=mix(a,vec3(0.115,0.075,0.050),rail*step(0.5,n.y));
      if(n.y<0.5) a=stoneAt(p.xy).albedo*0.24*(0.5+0.9*texture2D(uNoise,vec2(p.x*0.03,p.y*0.02)).z)*(1.0-0.5*stripe(p.x/9.0,0.04));
      // 光った頭が、灯りの方を向いて長く光る
      // 構内の高い投光器
      vec2 yard=vec2(fract(p.x/60.0+0.5)-0.5,fract((p.z+38.0)/45.0)-0.5)*vec2(60.0,45.0);
      c=a*shade*(0.45+0.55*max(dot(gn,normalize(vec3(0.5,0.7,0.5))),0.0)/0.7)*(TUBES*e*0.36+vec3(0.030,0.036,0.052)+vec3(1.0,0.80,0.56)*0.55*exp(-dot(yard,yard)/420.0));
      // 磨かれた頭の細い照り。強さは灯りの近さと、錆の残り方で変わる
      vec3 rr=reflect(-V,normalize(n+vec3(0.0,0.0,(rust.w-0.5)*0.25))); c+=rail*step(0.5,n.y)*(envAt(rr,0.24)*0.55+vec3(0.85,0.92,1.0)*0.55*e*pow(1.0-max(dot(n,V),0.0),3.0)*(0.35+0.65*stripe(p.x/5.0,0.68)))*(0.5+rust.y);
      if(n.y>0.5) c+=envAt(reflect(-V,gn),0.42)*envSpecular(vec3(0.03),0.45,max(dot(n,V),0.0))*(1.0-rail)*(0.15+0.35*worn)*shade;
      gl_FragColor=vec4(air(c,p),1.0); return;
    }
    if(mat==1){
      vec3 k=hash(vec3(floor(p.xz/0.4),1.0)); a=vec3(0.22,0.222,0.225)*(0.88+0.24*k.x)*(1.0-0.45*max(stripe(p.x/0.8,0.03),stripe(p.z/0.8,0.03)));
      // 側面は汚れたコンクリート。床から下ほど暗い
      if(n.y<0.5){ Surface g=stoneAt(p.xy*vec2(0.5,1.0)); a=g.albedo*0.34*mix(0.35,1.0,smoothstep(7.0,8.0,p.y))*(0.45+1.0*texture2D(uNoise,vec2(p.x*0.021,p.y*0.03)).z)*(1.0-0.6*stripe(p.x/3.0,0.02)); }
      float z[${PLATFORMS.length}]=float[](${PLATFORMS.map((q) => f(q.z)).join(",")});
      float d=99.0; for(int i=0;i<${PLATFORMS.length};i++) d=min(d,abs(p.z-z[i]));
      tile=smoothstep(3.2,2.4,d)*step(0.5,n.y);
      a=mix(a,vec3(0.72,0.54,0.06),step(2.55,d)*step(d,2.85)*step(0.5,n.y)); a=mix(a,vec3(0.42)*(0.7+0.6*texture2D(uNoise,p.xz*0.3).w),step(3.45,d)*step(0.5,n.y));
    }
    if(mat==2) a=dot(n,vec3(0.0,1.0,0.0))>0.0?vec3(0.20,0.215,0.24)*(1.0-0.35*stripe(p.x/1.1,0.08)):vec3(0.50);
    if(mat==3) a=vec3(0.16,0.17,0.18);
    float under=n.y<0.0||p.y<12.0?1.0:0.0;
    c=a*(TUBES*e*(mat==3?0.30:0.42)*(p.y>12.0?under:1.0)+vec3(0.020,0.026,0.044)+vec3(0.05,0.035,0.02)*exp(-max(p.y-7.0,0.0)*0.2));
    c*=0.62+0.80*texture2D(uNoise,p.xz/17.0+p.y*0.05).z;
    c+=envAt(reflect(-V,n),mat==2?0.42:0.55)*(0.05+0.5*pow(1.0-max(dot(n,V),0.0),4.0));
    // 磨かれた床に、天井の蛍光灯の列が映る
    if(tile>0.0){
      vec3 r=reflect(-V,n); vec3 q=p+r*(4.2/max(r.y,0.05)); float near=99.0;
      float z[${PLATFORMS.length}]=float[](${PLATFORMS.map((s) => f(s.z)).join(",")});
      for(int i=0;i<${PLATFORMS.length};i++) near=min(near,abs(abs(q.z-z[i])-1.7));
      c+=TUBES*tile*exp(-near*near*3.5)*(0.35+0.65*stripe((q.x)/5.0,0.68))*(0.06+0.8*pow(1.0-max(dot(n,V),0.0),3.0))*step(8.2,q.y);
    }
  }
  gl_FragColor=vec4(air(c,p),1.0);
}`;

// 断面を車体の長さに沿ってつなぐ。x は先頭を 0 とし、後ろへ向かって負。両端の車両だけ鼻先をすぼめる
function trainGeometry(kind, cars) {
  const { length, width } = CAR[kind];
  const height = CAR[kind].height + 0.6;
  const bullet = kind === "shinkansen";
  const K = 24;
  const ring = (x, tip) => {
    let [w, top, bottom] = [1, 1, 0];
    if (bullet) {
      const q = Math.min(1, tip / 10.5);
      w = 0.16 + 0.84 * Math.sin((Math.min(1, q * 1.25) * Math.PI) / 2) ** 0.62;
      top = 0.20 + 0.80 * (q * q * (3 - 2 * q)) ** 0.78;
      bottom = 0.09 * (1 - Math.min(1, q * 5)) ** 2;
    } else {
      const q = Math.min(1, tip / 0.5);
      w = 0.93 + 0.07 * Math.sqrt(q);
      top = 0.95 + 0.05 * Math.sqrt(q);
    }
    return Array.from({ length: K }, (_, i) => {
      const a = (i / K) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const y = 0.5 + 0.5 * Math.sign(s) * Math.abs(s) ** 0.42;
      return [x, (bottom + (top - bottom) * y) * height, Math.sign(c) * Math.abs(c) ** (s > 0 ? 0.36 : 0.22) * (width / 2) * w];
    });
  };
  const position = [];
  for (let i = 0; i < cars; i++) {
    const [x0, x1] = [-i * length - (i ? 0.25 : 0), -(i + 1) * length + (i < cars - 1 ? 0.25 : 0)];
    const steps = [];
    const nose = bullet ? [0, 0.15, 0.4, 0.8, 1.4, 2.2, 3.2, 4.3, 5.5, 6.8, 8.2, 9.6, 10.5] : [0, 0.04, 0.15, 0.3, 0.5];
    if (i === 0) nose.forEach((d) => steps.push([x0 - d, d]));
    else steps.push([x0, 99]);
    if (i === cars - 1) [...nose].reverse().forEach((d) => steps.push([x1 + d, d]));
    else steps.push([x1, 99]);
    const rings = steps.map(([x, tip]) => ring(x, tip));
    for (let k = 0; k < rings.length - 1; k++) {
      for (let j = 0; j < K; j++) {
        const [a, b, c, d] = [rings[k][j], rings[k][(j + 1) % K], rings[k + 1][(j + 1) % K], rings[k + 1][j]];
        position.push(...a, ...b, ...c, ...a, ...c, ...d);
      }
    }
    for (const r of [rings[0], rings.at(-1)]) for (let j = 1; j < K - 1; j++) position.push(...r[0], ...r[j], ...r[j + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.computeVertexNormals();
  return g;
}

const TRAIN_FRAG = /* glsl */ `
varying vec3 vWorld, vN, vP; uniform float uKind, uLength, uTotal, uSeed;
uniform sampler2D uNoise;
${AIR}
${HASH}
${PBR}
float inside(float x, float a, float b){ float w=max(fwidth(x),1e-4)*0.7; return smoothstep(a-w,a+w,x)*(1.0-smoothstep(b-w,b+w,x)); }
// 向いている側で、いちばん近いホームの中心の z
float track_(float z, float dir){
  float q[${PLATFORMS.length}]=float[](${PLATFORMS.map((p) => f(p.z)).join(",")}); float best=999.0, r=z+dir*30.0;
  for(int i=0;i<${PLATFORMS.length};i++){ float d=(q[i]-z)*dir; if(d>0.0&&d<best){ best=d; r=q[i]; } }
  return r;
}
void main(){
  vec3 n=normalize(vN), V=normalize(cameraPosition-vWorld), p=vP; if(dot(n,V)<0.0) n=-n;
  float s=-p.x, y=p.y, car=floor(s/uLength), u=s-car*uLength, tip=min(s,uTotal-s);
  float side=smoothstep(0.55,0.8,abs(n.z)), emit=0.0; vec3 a, glow=vec3(1.0,0.90,0.72);
  vec3 h=hash(vec3(car,uSeed,1.0));
  if(uKind<0.5){
    a=mix(vec3(0.80,0.82,0.85),vec3(0.36,0.38,0.42),smoothstep(0.7,0.95,n.y)*smoothstep(8.0,11.0,tip));
    float body=smoothstep(8.6,9.6,tip);
    float band=inside(y,1.66,1.98)+inside(y,1.46,1.54);
    a=mix(a,vec3(0.012,0.055,0.33),min(band,1.0)*smoothstep(3.0,5.5,tip)*step(0.25,abs(n.z)));
    a*=y<0.62?0.35:1.0;
    float cell=(u-3.0)/1.04; float win=inside(fract(cell),0.17,0.83)*step(0.0,cell)*step(cell,18.0)*inside(y,2.28,2.92)*side*body;
    float seat=hash(vec3(floor(cell),car,uSeed+4.0)).x;
    // 窓の奥: 天井の間接照明・荷棚・背もたれ
    float up=(y-2.28)/0.64; emit=win*(0.42+0.30*seat+0.75*smoothstep(0.62,0.95,up)-0.22*inside(up,0.50,0.60))*(1.0-0.62*step(up,0.36+0.10*seat)*step(0.22,seat)); a=mix(a,vec3(0.01),win);
    float door=(inside(u,1.2,1.24)+inside(u,2.1,2.14)+inside(u,22.9,22.94)+inside(u,23.8,23.84))*inside(y,0.9,3.2)*side*body; a*=1.0-0.6*min(door,1.0);
    // 運転台の窓
    float cab=inside(tip,5.3,7.4)*smoothstep(1.75,1.95,y)*smoothstep(0.95,0.75,abs(p.z)/1.7+0.12*(tip-5.3)); a=mix(a,vec3(0.008,0.010,0.014),cab);
  } else {
    bool ring=uKind>1.5;
    vec3 line=ring?vec3(0.20,0.62,0.10):vec3(0.92,0.27,0.02);
    a=vec3(0.50,0.52,0.54)*(0.94+0.06*stripe(y*6.0,0.5));
    float cell=u/5.0, q=fract(cell)*5.0;
    float door=inside(q,1.85,3.15);
    float win=(inside(q,0.35,1.6)+inside(q,3.4,4.65)+inside(q,1.98,2.44)+inside(q,2.56,3.02))*inside(y,1.75,2.85)*side*smoothstep(0.9,1.5,tip);
    float strip=ring?door*inside(y,0.75,3.1):inside(y,3.02,3.3)+inside(y,1.18,1.44);
    a=mix(a,line,min(strip,1.0)*side*(1.0-min(win,1.0)));
    a*=1.0-0.5*(inside(q,2.48,2.52))*side*inside(y,0.7,3.1);
    float front=smoothstep(0.55,0.8,abs(n.x))*step(tip,0.6);
    float mask=front*inside(y,1.35,3.75); a=mix(a,line,front); a=mix(a,vec3(0.010),mask);
    float board=front*inside(y,3.25,3.6)*step(abs(p.z),0.85);
    emit=min(win,1.0)*(0.85+0.3*h.x)*(1.0-0.35*step(y,2.2)*hash(vec3(floor(u/0.5),car,uSeed)).x)+board*stripe(p.z*5.0,0.6)*0.9; a=mix(a,vec3(0.01),min(win,1.0));
    glow=vec3(0.96,0.95,0.88);
  }
  a*=smoothstep(-0.1,0.7,y)*(1.0-0.30*smoothstep(1.35,0.75,y)); a*=1.0-0.30*side*max(stripe(u/6.25,0.006),inside(y,2.06,2.075));
  float lamp=smoothstep(${f(Math.max(...PLATFORMS.map((p) => p.x)) + 20)},100.0,abs(vWorld.x));
  vec3 light=vec3(0.90,0.96,1.0)*(0.07+0.17*lamp*(0.35+0.65*abs(n.z))*mix(0.65,1.15,smoothstep(0.4,3.0,y)))+vec3(0.05,0.06,0.09)*max(n.y,0.0);
  float fr=0.04+0.6*pow(1.0-max(dot(n,V),0.0),4.0);
  a*=0.84+0.32*texture2D(uNoise,vec2(s*0.05,y*0.11)+uSeed*0.17).z;
  vec3 c=a*light+envAt(reflect(-V,n),0.16)*fr*1.5;
  // 塗装の艶。丸い肩にホームの蛍光灯の列が映り、胴には向かいの屋根の影が帯になって残る
  vec3 rv=reflect(-V,normalize(n+vec3(0.0,(texture2D(uNoise,vec2(s*0.04,y*0.3)).y-0.5)*0.05,0.0))); float hit=(12.3-vWorld.y)/max(rv.y,0.02), at=abs(vWorld.z+rv.z*hit-track_(vWorld.z,sign(rv.z)));
  c+=vec3(0.90,0.96,1.0)*lamp*step(0.02,rv.y)*exp(-at*at*0.55)*(0.55+0.45*stripe((vWorld.x+rv.x*hit)/5.0,0.68))*(0.10+fr)*0.85*(1.0-min(emit,1.0));
  c*=mix(0.72,1.0,smoothstep(0.02,0.30,rv.y+0.25));
  // 屋根の継ぎ目と空調の箱
  float roof=smoothstep(0.75,0.95,n.y); c*=1.0-roof*(0.35*stripe(u/2.5,0.03)+0.30*inside(fract(u/12.5),0.35,0.65)*step(abs(p.z),0.85));
  c+=glow*emit*1.7;
  gl_FragColor=vec4(air(c,vWorld),1.0);
}`;

export function createRailway(uniforms, shared) {
  const base = new THREE.Mesh(structure(), new THREE.ShaderMaterial({ uniforms: { ...shared }, vertexShader: BUILDER_VERT, fragmentShader: FRAG, side: THREE.DoubleSide }));
  base.frustumCulled = false;
  const running = TRACKS.filter((t) => t.kind);
  const signals = GANTRIES.length * TRACKS.length;
  const lights = new Sprites(running.length * 4 + signals, uniforms);
  const trains = running.map((track, i) => {
    const { length } = CAR[track.kind];
    const mesh = new THREE.Mesh(trainGeometry(track.kind, track.cars), new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { ...shared, uKind: { value: { shinkansen: 0, chuo: 1, yamanote: 2 }[track.kind] }, uLength: { value: length }, uTotal: { value: length * track.cars }, uSeed: { value: i } },
      vertexShader: "varying vec3 vWorld, vN, vP; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vWorld=w.xyz; vP=position; vN=mat3(modelMatrix)*normal; gl_Position=projectionMatrix*viewMatrix*w; }",
      fragmentShader: TRAIN_FRAG,
    }));
    mesh.scale.x = track.dir;
    mesh.position.set(0, DECK + 0.35, track.z);
    mesh.frustumCulled = false;
    const bullet = track.kind === "shinkansen";
    for (let k = 0; k < 2; k++) lights.push([0, 0, 0], bullet ? [15, 15, 14] : [11, 10.4, 9], 0.17, { minPx: 0.8, kind: 1 });
    for (let k = 0; k < 2; k++) lights.push([0, 0, 0], [6.5, 0.4, 0.15], 0.14, { minPx: 0.7, kind: 2 });
    return { track, mesh, total: length * track.cars, bullet };
  });
  for (const x of GANTRIES) {
    TRACKS.forEach((t, i) => lights.push([x + 0.3, 14.9, t.z + 1.2], (Math.abs(Math.round(x / 30)) * 7 + i * 3) % 5 ? [0.25, 3.6, 1.7] : [5, 0.35, 0.15], 0.09, { minPx: 0.6 }));
  }
  function update(t) {
    let i = 0;
    for (const { track, mesh, total, bullet } of trains) {
      const x = trainHead(track, t);
      mesh.position.x = x;
      mesh.updateMatrixWorld();
      // 止まっている列車も、灯りの向きだけは持たせる
      const v = track.dir * Math.max(track.speed, 0.01);
      const [inset, y, w] = bullet ? [1.7, DECK + 1.72, 0.78] : [-0.04, DECK + 1.5, 1.0];
      for (const s of [-1, 1]) lights.move(i++, x - track.dir * inset, y, track.z + s * w, v, 0, 0);
      for (const s of [-1, 1]) lights.move(i++, x - track.dir * (total - inset), y, track.z + s * w, v, 0, 0);
    }
    lights.upload();
  }
  return { meshes: [base, ...trains.map((t) => t.mesh), lights.mesh], update };
}
