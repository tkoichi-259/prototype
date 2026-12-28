// 冬枯れの並木、街灯、車
import * as THREE from "../../../shared/lib/three/three.module.min.js";
import { mulberry32 } from "../../../shared/core/random.js";
import { LAMPS, TREES, TREE_KINDS } from "./layout.js";
import { CARS, ROAD_LAMPS, carAt } from "./traffic.js";
import { AIR, HASH, PBR, Sprites } from "./kit.js";
import { SITE_LIGHT } from "./ground.js";

// 枝や鎖のような細い棒の束。1 本は [始点, 終点, 始点の半径, 終点の半径]。
// 遠くで画素より細くなる枝は、頂点シェーダーで画素の幅まで太らせ、太らせたぶん暗くする（そのまま描くと、枝が点々に切れてちらつく）
export function rodGeometry(rods, sidesOf = () => 3) {
  const [base, out, radius] = [[], [], []];
  const [e, u, w] = Array.from({ length: 3 }, () => new THREE.Vector3());
  for (const [p, q, r0, r1] of rods) {
    e.copy(q).sub(p).normalize();
    u.set(e.y, -e.x, 0.01).cross(e).normalize();
    w.crossVectors(e, u);
    const n = sidesOf(r0);
    for (let k = 0; k < n; k++) {
      const [a, b] = [(k / n) * Math.PI * 2, ((k + 1) / n) * Math.PI * 2];
      for (const [o, r, t] of [[p, r0, a], [p, r0, b], [q, r1, b], [p, r0, a], [q, r1, b], [q, r1, a]]) {
        base.push(o.x, o.y, o.z);
        out.push(u.x * Math.cos(t) + w.x * Math.sin(t), u.y * Math.cos(t) + w.y * Math.sin(t), u.z * Math.cos(t) + w.z * Math.sin(t));
        radius.push(r);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(base, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(out, 3));
  g.setAttribute("aRadius", new THREE.Float32BufferAttribute(radius, 1));
  return g;
}
export const ROD_VERT = /* glsl */ `
attribute float aRadius, aLit; uniform float uPx; varying vec3 vWorld, vN, vRoot; varying float vThin, vLit;
void main(){
  float s=length(instanceMatrix[0].xyz); vec3 c=(instanceMatrix*vec4(position,1.0)).xyz; vN=normalize(mat3(instanceMatrix)*normal);
  vec4 q=viewMatrix*vec4(c,1.0); float r=aRadius*s, need=0.42*max(-q.z,0.3)/uPx, R=max(r,need); vThin=r/R; vLit=aLit;
  vWorld=c+vN*R; vRoot=c-instanceMatrix[3].xyz; gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.0);
}`;

// 欅の枝ぶり。幹が低い所で数本に割れ、折れ曲がりながら細かく分かれて扇形に開く
function grow(random, look) {
  const rods = [];
  const up = new THREE.Vector3(0, 1, 0);
  const jitter = (k) => new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(k);
  const branch = (from, dir, length, radius, level) => {
    // 1 本を 2〜4 節に折り、節ごとに向きを変える
    const n = level === 0 ? 4 : level < 3 ? 3 : 2;
    const d = dir.clone();
    let p = from.clone();
    const thin = level === 0 ? 0.72 : 0.62;
    for (let i = 0; i < n; i++) {
      d.add(jitter(level === 0 ? 0.13 : 0.34 + level * 0.05)).addScaledVector(up, level > 1 ? 0.05 : 0).normalize();
      const q = p.clone().addScaledVector(d, length / n);
      const [r0, r1] = [radius * (1 - ((1 - thin) * i) / n), radius * (1 - ((1 - thin) * (i + 1)) / n)];
      rods.push([p, q, r0, r1]);
      p = q;
      // 節から出る小枝。片側だけに付くことが多い
      if (level > 0 && level < 6 && random() < look.twig) {
        const side = jitter(2).addScaledVector(d, 0.9).addScaledVector(up, 0.35).normalize();
        branch(p, side, length * (0.32 + random() * 0.36), r1 * 0.42, Math.max(level + 2, 4));
      }
    }
    if (level >= 6) return;
    const count = level === 0 ? look.leaders : random() < 0.22 ? 3 : random() < 0.1 ? 1 : 2;
    const turn = random() * 7;
    for (let i = 0; i < count; i++) {
      const a = turn + ((i + random() * 0.7) / count) * Math.PI * 2;
      const open = level === 0 ? look.open * (0.7 + random() * 0.6) : 0.18 + random() * 0.46;
      const side = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      side.addScaledVector(d, -side.dot(d)).normalize();
      const next = d.clone().multiplyScalar(Math.cos(open)).addScaledVector(side, Math.sin(open)).addScaledVector(up, 0.10).normalize();
      branch(p, next, (level === 0 ? 2.4 : length * 0.74) * (0.66 + random() * 0.62), radius * thin * (count > 2 ? 0.62 : 0.74) * (0.8 + random() * 0.3), level + 1);
    }
  };
  branch(new THREE.Vector3(), up.clone(), look.trunk, 0.19, 0);
  // めり込みの検査に使う大きさ（半径 3.6 m・高さ 11 m）へ収める
  let [reach, top] = [0, 0];
  for (const [, q] of rods) [reach, top] = [Math.max(reach, Math.hypot(q.x, q.z)), Math.max(top, q.y)];
  const s = new THREE.Vector3(Math.min(3.6 / reach, 1.25), Math.min(10.8 / top, 1.25), Math.min(3.6 / reach, 1.25));
  const seen = new Set();
  for (const [p, q] of rods) for (const v of [p, q]) if (!seen.has(v)) seen.add(v.multiply(s));
  return rods;
}

export function createTrees(uniforms, shared) {
  const random = mulberry32(61);
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, uPx: uniforms.uPx },
    side: THREE.DoubleSide,
    vertexShader: ROD_VERT,
    // 根元に埋めた 2 灯が下から照らす。上の枝ほど急に暗くなり、灯りに背を向けた側は黒い
    fragmentShader: `varying vec3 vWorld, vN, vRoot; varying float vThin, vLit; uniform sampler2D uNoise; ${AIR} ${HASH} ${PBR} ${SITE_LIGHT}
      void main(){ vec3 n=normalize(vN), V=normalize(cameraPosition-vWorld); vec2 q=vec2(atan(n.z,n.x)*0.35+vWorld.x*0.2,vWorld.y);
        vec4 a=texture2D(uNoise,q*vec2(0.55,0.23)), b=texture2D(uNoise,q*vec2(1.7,0.6)+0.4);
        n=normalize(n+vec3(b.y-0.5,(b.x-0.5)*0.8,b.w-0.5)*1.1);
        vec3 bark=mix(vec3(0.115,0.098,0.080),vec3(0.30,0.265,0.215),smoothstep(0.40,0.62,a.y))*(0.45+1.1*b.w);
        float bed=fract(vLit*7.31)*6.2831853; vec3 e=vec3(0.0);
        for(int i=0;i<2;i++){ vec3 o=vec3(cos(bed+float(i)*2.3),0.0,sin(bed+float(i)*2.3))*1.15+vec3(0.0,0.05,0.0); vec3 l=o-vRoot; float d2=dot(l,l); l*=inversesqrt(d2);
          float cone=smoothstep(0.35,0.80,-l.y); e+=mix(vec3(1.0,0.76,0.46),vec3(1.0,0.90,0.74),fract(vLit*3.7))*(i==0?1.0:0.55)*cone/(5.0+0.42*d2)*(0.25+0.75*max(dot(n,l),0.0)); }
        e*=34.0*(vLit<0.2?0.05:0.35+0.95*vLit);
        vec3 lamp=lampsAt(vWorld.xz)*0.55*exp(-max(vRoot.y-4.0,0.0)*0.35)*(0.35+0.65*abs(dot(n,V)));
        vec3 c=bark*(e+lamp+facadeAt(vWorld.xz)*0.5*max(-n.z,0.0))+ambient(bark,n,V,0.8,0.0,0.5)*0.4;
        gl_FragColor=vec4(air(c*mix(0.25,1.0,vThin),vWorld),1.0); }`,
  });
  const m = new THREE.Matrix4();
  return Array.from({ length: TREE_KINDS }, (_, k) => {
    const list = TREES.filter((t) => t.kind === k);
    const look = { trunk: 1.9 + random() * 1.5, leaders: 3 + Math.floor(random() * 3), open: 0.40 + random() * 0.24, twig: 0.5 + random() * 0.25 };
    const g = rodGeometry(grow(random, look), (r) => (r > 0.08 ? 7 : r > 0.03 ? 4 : 3));
    g.setAttribute("aLit", new THREE.InstancedBufferAttribute(Float32Array.from(list, (t) => t.lit), 1));
    const mesh = new THREE.InstancedMesh(g, material, list.length);
    for (const [i, t] of list.entries()) mesh.setMatrixAt(i, m.makeRotationY(t.turn).scale(new THREE.Vector3(t.scale, t.scale, t.scale)).setPosition(t.x, 0, t.z));
    mesh.frustumCulled = false;
    return mesh;
  });
}

export function createLamps(uniforms) {
  const all = [...LAMPS, ...ROAD_LAMPS];
  const sprites = new Sprites(all.length, uniforms);
  const pole = new THREE.CylinderGeometry(0.05, 0.09, 1, 8).translate(0, 0.5, 0);
  const material = (body) => new THREE.ShaderMaterial({
    vertexShader: "varying vec3 vWorld, vP; void main(){ vec4 w=instanceMatrix*vec4(position,1.0); vWorld=w.xyz; vP=position; gl_Position=projectionMatrix*viewMatrix*w; }",
    fragmentShader: `varying vec3 vWorld, vP; ${AIR} void main(){ gl_FragColor=vec4(air(${body},vWorld),1.0); }`,
  });
  const poles = new THREE.InstancedMesh(pole, material("vec3(0.022,0.020,0.018)*(0.25+2.6*pow(vP.y,6.0))"), all.length);
  // 灯具は縦長の角灯。硝子は下が明るく、笠の際は暗い
  const lantern = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.20, 0.14, 0.52, 6), material("mix(vec3(1.0,0.86,0.64)*9.0*smoothstep(0.30,-0.05,vP.y),vec3(0.012),step(0.20,vP.y))"), all.length);
  const m = new THREE.Matrix4();
  for (const [i, [x, z, h]] of all.entries()) {
    poles.setMatrixAt(i, m.makeScale(1, h, 1).setPosition(x, 0, z));
    lantern.setMatrixAt(i, m.identity().setPosition(x, h + 0.2, z));
    const white = i >= LAMPS.length && i % 3 !== 0;
    sprites.push([x, h + 0.14, z], white ? [2.3, 2.4, 2.5] : [2.9, 2.35, 1.6], 0.34, { minPx: 0.75 });
  }
  poles.frustumCulled = lantern.frustumCulled = false;
  return [poles, lantern, sprites.mesh];
}

const NOTHING = new THREE.Vector3(0, 0, 0);

// 車体は、横から見た輪郭を幅の方向へ少しすぼめて押し出したもの
function carGeometry() {
  const side = [[-2.3, 0.32], [2.25, 0.32], [2.3, 0.62], [2.12, 0.82], [1.15, 0.95], [0.45, 1.4], [-0.95, 1.45], [-1.75, 1.0], [-2.25, 0.93]];
  const width = (y) => (y > 0.97 ? 0.66 : 0.9);
  const position = [];
  const tri = (...p) => position.push(...p.flat());
  for (let i = 0; i < side.length; i++) {
    const [a, b] = [side[i], side[(i + 1) % side.length]];
    const [wa, wb] = [width(a[1]), width(b[1])];
    tri([a[0], a[1], -wa], [b[0], b[1], -wb], [b[0], b[1], wb], [a[0], a[1], -wa], [b[0], b[1], wb], [a[0], a[1], wa]);
  }
  const lower = [side[0], side[1], side[2], side[3], side[4], side[7], side[8]];
  const upper = [side[4], side[5], side[6], side[7]];
  for (const s of [-1, 1]) for (const f of [lower, upper]) for (let i = 1; i < f.length - 1; i++) tri(...[f[0], f[i], f[i + 1]].map(([x, y]) => [x, y, s * width(y)]));
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.computeVertexNormals();
  return g;
}

export function createCars(uniforms, shared) {
  const n = CARS.length;
  const lights = new Sprites(n * 4 + CARS.filter((c) => c.taxi).length, uniforms);
  const g = carGeometry();
  g.setAttribute("aPaint", new THREE.InstancedBufferAttribute(Float32Array.from(CARS, (c) => c.paint), 1));
  const bodies = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
    uniforms: { ...shared },
    side: THREE.DoubleSide,
    vertexShader: "attribute float aPaint; varying vec3 vWorld, vN, vP; varying float vPaint; void main(){ vec4 w=instanceMatrix*vec4(position,1.0); vWorld=w.xyz; vP=position; vN=mat3(instanceMatrix)*normal; vPaint=aPaint; gl_Position=projectionMatrix*viewMatrix*w; }",
    fragmentShader: `varying vec3 vWorld, vN, vP; varying float vPaint; ${AIR} ${PBR} ${HASH} ${SITE_LIGHT}
      void main(){ vec3 V=normalize(cameraPosition-vWorld), n=normalize(vN); n*=sign(dot(n,V));
        vec3 paint=vPaint<0.35?vec3(0.02,0.022,0.028):vPaint<0.6?vec3(0.30,0.31,0.32):vPaint<0.8?vec3(0.05,0.07,0.14):vec3(0.12,0.12,0.13);
        float glass=step(0.985,vP.y)*step(vP.y,1.38); paint=mix(paint,vec3(0.006),glass);
        float f=0.05+0.7*pow(1.0-max(dot(n,V),0.0),4.0); vec3 r=reflect(-V,n);
        vec3 c=paint*(vec3(0.010)+lampsAt(vWorld.xz)*(0.25+0.75*max(n.y,0.0))+facadeAt(vWorld.xz)*(0.3+0.9*max(-n.z,0.0)));
        c+=envAt(r,mix(0.12,0.03,glass))*1.2*f;
        // 車輪と、車体の下の影・扉の継ぎ目
        float tyre=min(length(vP.xy-vec2(1.42,0.34)),length(vP.xy-vec2(-1.38,0.34))); c=mix(c,vec3(0.0025)+c*0.25*smoothstep(0.21,0.19,tyre),smoothstep(0.35,0.32,tyre)*step(0.6,abs(vP.z)));
        c*=1.0-0.7*smoothstep(0.02,0.005,abs(vP.x+0.15))*step(vP.y,1.35);
        gl_FragColor=vec4(air(c*smoothstep(0.1,0.6,vP.y),vWorld),1.0); }`,
  }), n);
  // 前照灯が路面に落とす光
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(15, 6.4).rotateX(-Math.PI / 2).translate(9.6, 0.03, 0), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: "varying vec3 vWorld; varying vec2 vP; void main(){ vec4 w=instanceMatrix*vec4(position,1.0); vWorld=w.xyz; vP=vec2((position.x-2.1)/15.0,position.z/3.2); gl_Position=projectionMatrix*viewMatrix*w; }",
    fragmentShader: `varying vec3 vWorld; varying vec2 vP; ${AIR}
      void main(){ float e=smoothstep(0.0,0.12,vP.x)*pow(max(1.0-vP.x,0.0),1.6); float y=vP.y/(0.45+0.55*vP.x);
        gl_FragColor=vec4(vec3(1.0,0.95,0.86)*0.055*e*exp(-y*y*2.6)*smoothstep(1.0,0.8,abs(vP.y))*exp(-airDepth(vWorld)),1.0); }`,
  }), n);
  for (const mesh of [bodies, pools]) mesh.frustumCulled = false;
  pools.renderOrder = 5;
  for (const c of CARS) {
    // 停まっている車は小さな灯りだけを残す
    const k0 = c.road.parked ? 0.06 : 1;
    for (let k = 0; k < 2; k++) lights.push([0, 0, 0], [11 * k0, 10.2 * k0, 8.8 * k0], 0.12, { minPx: 0.7, kind: 1, trail: 0.32 });
    for (let k = 0; k < 2; k++) lights.push([0, 0, 0], [7.0 * k0, 0.26 * k0, 0.09 * k0], 0.10, { minPx: 0.7, kind: 2, trail: 0.5 });
    if (c.taxi) lights.push([0, 0, 0], [2.4, 1.25, 0.35], 0.16, { minPx: 0.6 });
  }
  const m = new THREE.Matrix4();
  function update(t) {
    let i = 0;
    for (const [k, car] of CARS.entries()) {
      const { x, z, dx, dz } = carAt(car, t);
      m.set(dx, 0, -dz, x, 0, 1, 0, 0, dz, 0, dx, z, 0, 0, 0, 1);
      bodies.setMatrixAt(k, m);
      if (car.road.parked) m.scale(NOTHING);
      pools.setMatrixAt(k, m);
      const v = car.speed || 1e-3; // 灯りの向きは速度から読むので、停まっていても 0 にしない
      const put = (a, y, b) => lights.move(i++, x + dx * a - dz * b, y, z + dz * a + dx * b, dx * v, 0, dz * v);
      put(2.32, 0.68, -0.66);
      put(2.32, 0.68, 0.66);
      put(-2.34, 0.8, -0.7);
      put(-2.34, 0.8, 0.7);
      if (car.taxi) put(-0.2, 1.56, 0);
    }
    bodies.instanceMatrix.needsUpdate = pools.instanceMatrix.needsUpdate = true;
    lights.upload();
  }
  return { meshes: [bodies, pools, lights.mesh], update };
}
