// 広場の小物: 松と植え込み、車止めと鎖、バス、歩く人
import * as THREE from "../../../shared/lib/three/three.module.min.js";
import { mulberry32 } from "../../../shared/core/random.js";
import { BED_HEIGHT, BEDS, BOLLARD, BOLLARD_ROWS, BUS, BUSES, PEOPLE, PINES } from "./scatter.js";
import { AIR, HASH, PBR, Sprites } from "./kit.js";
import { SITE_LIGHT } from "./ground.js";
import { rodGeometry, ROD_VERT } from "./street.js";
import { surfaceGlsl } from "./textures.js";

const identity = new THREE.Matrix4();
const single = (geometry, material) => {
  geometry.setAttribute("aLit", new THREE.InstancedBufferAttribute(new Float32Array([1]), 1));
  const mesh = new THREE.InstancedMesh(geometry, material, 1);
  mesh.setMatrixAt(0, identity);
  mesh.frustumCulled = false;
  return mesh;
};

// 松の足元の灯り。1 本に 2 灯
const PINE_LAMPS = PINES.flatMap((p, i) => [[p.x + 0.7, 0.45, p.z + 0.95, i % 3 ? 1 : 0.55], [p.x - 0.8, 0.45, p.z + 0.5, i % 2 ? 0.35 : 0.8]]);
const PINE_LIGHT = /* glsl */ `
const vec4 PL[${PINE_LAMPS.length}]=vec4[](${PINE_LAMPS.map((v) => `vec4(${v.map((x) => x.toFixed(3)).join(",")})`).join(",")});
// wrap を上げるほど、裏へ回り込む（葉の束は光を通すので、板のようには陰らない）
vec3 pineLight(vec3 p, vec3 n, float wrap){ float e=0.0;
  for(int i=0;i<${PINE_LAMPS.length};i++){ vec3 l=PL[i].xyz-p; float d2=dot(l,l); if(d2>30.0) continue; l*=inversesqrt(d2); e+=PL[i].w*max((dot(n,l)+wrap)/(1.0+wrap),0.0)*smoothstep(0.05,0.55,-l.y)/(0.35+d2); }
  return vec3(1.0,0.78,0.48)*4.2*e; }
`;

function createPines(uniforms, shared) {
  const rods = [];
  const tufts = [];
  for (const pine of PINES) {
    const random = mulberry32(pine.seed);
    const r = (k) => (random() - 0.5) * k;
    // くねった幹。段ごとに左右へ振れ、枝の先に平たい葉の雲が乗る
    let p = new THREE.Vector3(pine.x, 0.2, pine.z);
    const steps = 6;
    let lean = pine.turn;
    const pads = [];
    for (let i = 0; i < steps; i++) {
      lean += 2.1 + r(1.4);
      const q = new THREE.Vector3(pine.x + Math.cos(lean) * pine.h * 0.075, 0.2 + ((i + 1) / steps) * (pine.h - 0.55), pine.z + Math.sin(lean) * pine.h * 0.075);
      const [r0, r1] = [0.032 * pine.h * (1 - i / (steps + 1)), 0.032 * pine.h * (1 - (i + 1) / (steps + 1))];
      const middle = p.clone().lerp(q, 0.5).add(new THREE.Vector3(r(0.16), 0, r(0.16)));
      rods.push([p, middle, r0, (r0 + r1) / 2], [middle, q, (r0 + r1) / 2, r1]);
      p = q;
      if (i === 0) continue;
      for (let k = 0; k < (i === steps - 1 ? 1 : 3 + Math.floor(random() * 2)); k++) {
        const top = i === steps - 1;
        const a = lean + k * 2.2 + r(0.8);
        const far = top ? 0 : pine.r * (1.02 - i / (steps + 2.5)) * (0.55 + random() * 0.45);
        const size = pine.h * (0.115 + random() * 0.085) * (top ? 1.05 : 1.25 - i * 0.07);
        const at = new THREE.Vector3(q.x + Math.cos(a) * far * 0.8, q.y + 0.10 + r(0.16), q.z + Math.sin(a) * far * 0.8);
        if (!top) {
          const elbow = q.clone().lerp(at, 0.5).add(new THREE.Vector3(r(0.2), -0.09, r(0.2)));
          rods.push([q, elbow, r1 * 0.62, r1 * 0.45], [elbow, at, r1 * 0.45, r1 * 0.2]);
        }
        pads.push([at, size]);
      }
    }
    for (const [at, size] of pads) {
      const n = Math.round(190 * (size / 0.4) ** 2);
      for (let i = 0; i < n; i++) {
        // 平たい半球。縁はむらに欠けさせる
        const a = random() * Math.PI * 2;
        const u = Math.sqrt(random()) * (0.78 + 0.30 * Math.sin(a * 3 + size * 40) * random());
        const y = Math.sqrt(Math.max(0, 1 - u * u)) * 0.58 * (0.15 + 0.85 * random());
        tufts.push([at.x + Math.cos(a) * u * size, at.y + y * size, at.z + Math.sin(a) * u * size, Math.cos(a) * u * 0.8 + r(0.5), 0.9 + r(0.3), Math.sin(a) * u * 0.8 + r(0.5), y / 0.58, 0.085 + random() * 0.05, random()]);
      }
    }
  }
  // 植え込み。刈り込んだ低い躑躅
  const random = mulberry32(733);
  for (const [x0, x1, z0, z1] of BEDS) {
    for (let i = 0; i < 5200; i++) {
      const [x, z] = [x0 + 0.35 + random() * (x1 - x0 - 0.7), z0 + 0.35 + random() * (z1 - z0 - 0.7)];
      const bump = 0.10 * Math.sin(x * 2.3 + z) + 0.08 * Math.sin(z * 3.1 - x * 1.3);
      tufts.push([x, BED_HEIGHT - 0.08 + bump + random() * 0.20, z, random() - 0.5, 0.8, random() - 0.5, random(), 0.055 + random() * 0.035, 2 + random()]);
    }
  }
  const blades = [];
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const tip = [c * 0.75, 0.62 + 0.3 * (k % 2), s * 0.75];
    blades.push(-s * 0.09, 0, c * 0.09, s * 0.09, 0, -c * 0.09, ...tip);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(blades, 3));
  const packed = new THREE.InstancedInterleavedBuffer(Float32Array.from(tufts.flat()), 9);
  for (const [i, name] of ["iAt", "iUp", "iMore"].entries()) g.setAttribute(name, new THREE.InterleavedBufferAttribute(packed, 3, i * 3));
  g.instanceCount = tufts.length;
  const needles = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { ...shared, uPx: uniforms.uPx }, side: THREE.DoubleSide,
    // iMore: 束の中の高さ / 大きさ / 乱数（2 以上は植え込み）
    vertexShader: `attribute vec3 iAt, iUp, iMore; uniform float uPx; varying vec3 vWorld, vN; varying vec3 vMore; varying float vTip;
      void main(){ vec3 u=normalize(iUp), a=normalize(cross(u,vec3(0.31,0.2,0.93))), b=cross(u,a); float d=-(viewMatrix*vec4(iAt,1.0)).z, s=iMore.y; vec3 q=position; q.xz*=1.0+max(0.0,0.5*d/uPx/(s*0.12)-1.0)*step(q.y,0.01);
        vWorld=iAt+(a*q.x+u*q.y+b*q.z)*s; vN=normalize(mix(u,a*position.x+b*position.z,0.35)); vMore=iMore; vTip=position.y; gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.0); }`,
    fragmentShader: `varying vec3 vWorld, vN, vMore; varying float vTip; ${AIR} ${HASH} ${PBR} ${SITE_LIGHT} ${PINE_LIGHT}
      void main(){ vec3 n=normalize(vN); float bush=step(1.9,vMore.z), k=fract(vMore.z);
        vec3 a=mix(mix(vec3(0.020,0.033,0.015),vec3(0.062,0.074,0.032),k),mix(vec3(0.022,0.040,0.016),vec3(0.060,0.062,0.026),k),bush)*(0.45+0.75*vTip);
        // 葉の雲は、下の縁が灯りを受け、中ほどは自分の影で黒い
        float under=mix(1.0,0.30,smoothstep(0.0,0.55,vMore.x));
        vec3 c=a*(pineLight(vWorld,normalize(vec3(n.x,-0.55,n.z)),0.30)*mix(under,0.55,bush)+pineLight(vWorld,n,0.05)*0.25+facadeAt(vWorld.xz)*0.35*max(-n.z+0.2,0.0)+lampsAt(vWorld.xz)*0.08*max(n.y,0.0)+envAt(n,1.0)*0.4);
        gl_FragColor=vec4(air(c,vWorld),1.0); }`,
  }));
  needles.frustumCulled = false;
  const wood = single(rodGeometry(rods, () => 7), new THREE.ShaderMaterial({
    uniforms: { ...shared, uPx: uniforms.uPx }, vertexShader: ROD_VERT,
    fragmentShader: `varying vec3 vWorld, vN; varying float vThin; uniform sampler2D uNoise; ${AIR} ${HASH} ${PBR} ${SITE_LIGHT} ${PINE_LIGHT}
      void main(){ vec3 n=normalize(vN); vec4 b=texture2D(uNoise,vec2(atan(n.z,n.x)*0.3,vWorld.y*0.9)); n=normalize(n+(b.xyw-0.5)*1.6);
        vec3 a=mix(vec3(0.05,0.036,0.026),vec3(0.20,0.14,0.095),smoothstep(0.35,0.65,b.y)); vec3 c=a*(pineLight(vWorld,n,0.0)+facadeAt(vWorld.xz)*0.4*max(-n.z,0.0)+envAt(n,1.0)*0.4);
        gl_FragColor=vec4(air(c*mix(0.3,1.0,vThin),vWorld),1.0); }`,
  }));
  // 囲いの石。上の角を斜めに落とす
  const stones = [];
  const quad = (a, b, c, d) => stones.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (const [x0, x1, z0, z1] of BEDS) {
    const [h, t, e] = [BED_HEIGHT, 0.32, 0.05];
    const ring = (o, y) => [[x0 + o, y, z1 - o], [x1 - o, y, z1 - o], [x1 - o, y, z0 + o], [x0 + o, y, z0 + o]];
    const rings = [ring(0, 0), ring(0, h - e), ring(e, h), ring(t, h), ring(t, h - 0.2)];
    for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) quad(rings[i][k], rings[i][(k + 1) % 4], rings[i + 1][(k + 1) % 4], rings[i + 1][k]);
    quad(...ring(t, h - 0.2));
  }
  const kerb = new THREE.BufferGeometry();
  kerb.setAttribute("position", new THREE.Float32BufferAttribute(stones, 3));
  kerb.computeVertexNormals();
  const curb = new THREE.Mesh(kerb, new THREE.ShaderMaterial({
    uniforms: { ...shared },
    vertexShader: "varying vec3 vWorld, vN; void main(){ vWorld=position; vN=normal; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0); }",
    fragmentShader: `varying vec3 vWorld, vN; ${AIR} ${HASH} ${PBR} ${SITE_LIGHT} ${PINE_LIGHT} ${surfaceGlsl("stone")}
      void main(){ vec3 n=normalize(vN); vec2 q=abs(n.y)>0.7?vWorld.xz:abs(n.x)>0.7?vWorld.zy:vWorld.xy; Surface s=stoneAt(q+vec2(0.0,0.1)); float soil=step(vWorld.y,${(BED_HEIGHT - 0.19).toFixed(3)})*step(0.9,n.y);
        vec3 a=mix(s.albedo*0.62,vec3(0.020,0.015,0.010),soil), L=normalize(vec3(0.0,0.9,-0.6));
        vec3 c=a*s.ao*(facadeAt(vWorld.xz)*(0.25+1.1*max(dot(n,normalize(vec3(0.0,0.45,-0.9))),0.0))+lampsAt(vWorld.xz)*(0.30+0.7*max(n.y,0.0))+pineLight(vWorld,n,0.0)*0.25+envAt(n,1.0)*0.4)*mix(0.45,1.0,smoothstep(0.0,0.10,vWorld.y));
        gl_FragColor=vec4(air(c,vWorld),1.0); }`,
  }));
  curb.frustumCulled = false;
  return [needles, wood, curb];
}

const STEEL = `varying vec3 vWorld, vN; varying float vThin; ${AIR} ${HASH} ${PBR} ${SITE_LIGHT}
  void main(){ vec3 n=normalize(vN), V=normalize(cameraPosition-vWorld); n*=sign(dot(n,V)+1e-4); vec3 r=reflect(-V,n), steel=vec3(0.55,0.55,0.56);
    vec3 near=lampsAt(vWorld.xz)*0.9+facadeAt(vWorld.xz)*(0.6+2.0*max(-n.z,0.0)); float brush=0.75+0.5*hash(vec3(floor(vWorld.y*180.0),floor(vWorld.x*7.0),3.0)).x;
    vec3 c=(envAt(r,0.38)*0.9+near*(0.22+0.50*pow(max(r.y,0.0),2.0)))*steel*brush*(0.35+0.65*smoothstep(0.0,0.35,vWorld.y));
    // 上のほうに巻いた反射材
    c=mix(c,vec3(0.55,0.56,0.58)*(near+0.02)*1.3,smoothstep(0.010,0.0,abs(vWorld.y-0.70)-0.035)*step(0.05,abs(n.x)+abs(n.z))*BAND);
    gl_FragColor=vec4(air(c*mix(0.35,1.0,vThin),vWorld),1.0); }`;

function createBollards(uniforms, shared) {
  const posts = BOLLARD_ROWS.flat();
  const [r, h] = [BOLLARD.r, BOLLARD.h];
  const body = new THREE.LatheGeometry([[r * 1.5, 0], [r * 1.5, 0.02], [r, 0.03], [r, h - 0.05], [r * 0.8, h - 0.015], [0, h]].map(([x, y]) => new THREE.Vector2(x, y)), 12);
  const post = new THREE.InstancedMesh(body, new THREE.ShaderMaterial({
    uniforms: { ...shared },
    vertexShader: "varying vec3 vWorld, vN; varying float vThin; void main(){ vec4 w=instanceMatrix*vec4(position,1.0); vWorld=w.xyz; vN=normal; vThin=1.0; gl_Position=projectionMatrix*viewMatrix*w; }",
    fragmentShader: `#define BAND 1.0\n${STEEL}`,
  }), posts.length);
  for (const [i, [x, z]] of posts.entries()) post.setMatrixAt(i, new THREE.Matrix4().setPosition(x, 0, z));
  post.frustumCulled = false;
  const links = [];
  for (const row of BOLLARD_ROWS) {
    for (let i = 0; i < row.length - 1; i++) {
      const at = (f) => new THREE.Vector3(row[i][0] + (row[i + 1][0] - row[i][0]) * f, h - 0.14 - 0.75 * f * (1 - f), row[i][1] + (row[i + 1][1] - row[i][1]) * f);
      for (let k = 0; k < 8; k++) links.push([at(k / 8), at((k + 1) / 8), 0.011, 0.011]);
    }
  }
  const chain = single(rodGeometry(links), new THREE.ShaderMaterial({ uniforms: { ...shared, uPx: uniforms.uPx }, side: THREE.DoubleSide, vertexShader: ROD_VERT, fragmentShader: `#define BAND 0.0\n${STEEL}` }));
  return [post, chain];
}

function createBuses(uniforms, shared) {
  const { length: l, width: w, height: h } = BUS;
  // 角を丸めた箱。輪郭を横から見て描き、幅の方向へ押し出す
  const s = new THREE.Shape();
  const [x, y0, y1, r] = [l / 2 - 0.1, 0.32, h - 0.1, 0.28];
  s.moveTo(-x + r, y0).lineTo(x - r, y0).quadraticCurveTo(x, y0, x, y0 + r).lineTo(x - 0.12, y1 - r).quadraticCurveTo(x - 0.15, y1, x - r - 0.15, y1).lineTo(-x + r, y1).quadraticCurveTo(-x, y1, -x, y1 - r).lineTo(-x, y0 + r).quadraticCurveTo(-x, y0, -x + r, y0);
  const g = new THREE.ExtrudeGeometry(s, { depth: w - 0.2, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.1, bevelSegments: 3, curveSegments: 5 }).translate(0, 0, -(w - 0.2) / 2);
  g.setAttribute("aTone", new THREE.InstancedBufferAttribute(Float32Array.from(BUSES, (b) => b.tone), 1));
  const mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
    uniforms: { ...shared },
    vertexShader: "attribute float aTone; varying vec3 vWorld, vN, vP; varying float vTone; void main(){ vec4 q=instanceMatrix*vec4(position,1.0); vWorld=q.xyz; vP=position; vN=normal; vTone=aTone; gl_Position=projectionMatrix*viewMatrix*q; }",
    fragmentShader: `varying vec3 vWorld, vN, vP; varying float vTone; ${AIR} ${HASH} ${PBR} ${SITE_LIGHT}
      void main(){ vec3 n=normalize(vN), V=normalize(cameraPosition-vWorld), r=reflect(-V,n); float side=step(0.7,abs(n.z)), front=step(0.7,n.x), rear=step(0.7,-n.x);
        vec3 band=vTone<0.25?vec3(0.03,0.16,0.10):vTone<0.5?vec3(0.35,0.03,0.03):vTone<0.8?vec3(0.02,0.06,0.22):vec3(0.30,0.13,0.02);
        vec3 paint=mix(vec3(0.42,0.41,0.38),band,step(vP.y,1.02)+step(2.62,vP.y)*step(vP.y,2.72)); float bay=vP.x/1.42;
        float glassS=side*step(1.12,vP.y)*step(vP.y,2.45)*step(abs(vP.x),4.85)*smoothstep(0.0,0.02,abs(fract(bay)-0.5)*-1.0+0.475);
        float door=step(0.7,n.z*-1.0)*step(3.2,vP.x)*step(vP.x,4.4)*step(0.45,vP.y)*step(vP.y,2.45)*(1.0-smoothstep(0.03,0.02,abs(vP.x-3.8)));
        float glassF=front*step(1.0,vP.y)*step(vP.y,2.55)*step(abs(vP.z),1.08), glassR=rear*step(1.35,vP.y)*step(vP.y,2.4)*step(abs(vP.z),0.95);
        float glass=max(max(glassS,door),max(glassF,glassR));
        // 車内。視線を少し奥へ送り、天井の灯り・座席・立っている人の影を置く
        vec3 q=vP-V*0.55/max(abs(dot(V,n)),0.35); float seat=step(q.y,1.62+0.10*step(0.5,fract(q.x/0.8))); vec3 who=hash(vec3(floor(q.x/0.62),floor(vTone*97.0),side*sign(n.z)+7.0));
        float head=smoothstep(0.15,0.11,length(vec2(fract(q.x/0.62)*0.62-0.31,q.y-1.80)))*step(0.55,who.x);
        vec3 inside=vec3(0.86,0.95,1.0)*mix(0.42,1.25,smoothstep(1.7,2.45,q.y))*(vTone>0.6?1.0:0.72); inside=mix(inside,vec3(0.05,0.055,0.09),seat*0.85); inside*=1.0-0.88*head; inside=mix(inside,inside*0.22,front);
        vec3 near=lampsAt(vWorld.xz)*(0.35+0.65*max(n.y,0.0))+facadeAt(vWorld.xz)*(0.3+0.8*max(-n.z,0.0))+0.008;
        float f=0.045+0.8*pow(1.0-max(dot(n,V),0.0),5.0); vec3 c=mix(paint*near,inside,glass)+envAt(r,mix(0.25,0.05,glass))*f;
        // 行き先の表示・灯火・車輪
        float sign_=max(front*step(2.62,vP.y)*step(vP.y,2.88)*step(abs(vP.z),0.72),side*step(2.50,vP.y)*step(vP.y,2.66)*step(2.2,vP.x)*step(vP.x,3.1)*step(n.z,0.0));
        c=mix(c,vec3(1.0,0.52,0.10)*(0.06+2.4*step(0.52,hash(floor(vP*vec3(28.0,28.0,28.0))).x)),sign_);
        c+=rear*vec3(1.0,0.05,0.02)*2.6*smoothstep(0.10,0.07,length(vec2(abs(vP.z)-0.98,vP.y-0.95)))+front*vec3(1.0,0.95,0.85)*3.0*smoothstep(0.11,0.08,length(vec2(abs(vP.z)-0.92,vP.y-0.78)));
        float tyre=min(length(vP.xy-vec2(2.75,0.46)),length(vP.xy-vec2(-2.75,0.46))); c=mix(c,vec3(0.003)+near*0.10*smoothstep(0.27,0.24,tyre),side*smoothstep(0.50,0.47,tyre));
        gl_FragColor=vec4(air(c*smoothstep(0.15,0.6,vP.y),vWorld),1.0); }`,
  }), BUSES.length);
  for (const [i, b] of BUSES.entries()) mesh.setMatrixAt(i, new THREE.Matrix4().setPosition(b.x, 0, b.z));
  mesh.frustumCulled = false;
  return [mesh];
}

// 人。遠目の影として見えればよいので、外套・脚・頭・鞄だけの粗い形を歩かせる
function createPeople(uniforms, shared) {
  const [position, normal, part] = [[], [], []];
  const add = (g, id, y0) => {
    const q = g.toNonIndexed();
    position.push(...q.attributes.position.array);
    normal.push(...q.attributes.normal.array);
    for (let i = 0; i < q.attributes.position.count; i++) part.push(id, y0);
  };
  const lathe = (list) => new THREE.LatheGeometry(list.map(([x, y]) => new THREE.Vector2(x, y)), 10);
  // 番号: 0 胴 / 1・-1 脚 / 2・-2 腕 / 3 頭 / 4 髪 / 5 鞄。後ろの値は振る支点の高さ
  add(lathe([[0.0, 0.40], [0.135, 0.41], [0.125, 0.52], [0.118, 0.60], [0.130, 0.70], [0.135, 0.79], [0.075, 0.845], [0.042, 0.86], [0.04, 0.885]]).scale(0.80, 1, 1.06), 0, 0);
  for (const s of [-1, 1]) {
    add(lathe([[0.0, 0.0], [0.030, 0.005], [0.030, 0.06], [0.040, 0.25], [0.055, 0.50]]).translate(0, 0, s * 0.058), s, 0.5);
    add(new THREE.SphereGeometry(0.03, 6, 4).scale(2.0, 0.8, 1).translate(0.035, 0.018, s * 0.058), s, 0.5);
    add(lathe([[0.0, 0.42], [0.022, 0.43], [0.028, 0.60], [0.040, 0.79], [0.0, 0.815]]).translate(0, 0, s * 0.142), s * 2, 0.79);
  }
  add(new THREE.SphereGeometry(0.058, 10, 8).scale(1.05, 1.25, 0.92).translate(0.012, 0.935, 0), 3, 0);
  add(new THREE.SphereGeometry(0.064, 10, 8).scale(1.02, 1.18, 0.96).translate(-0.008, 0.945, 0), 4, 0);
  add(new THREE.BoxGeometry(0.17, 0.13, 0.05).translate(0.0, 0.37, 0.185), 5, 0);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute("aPart", new THREE.Float32BufferAttribute(part, 2));
  g.setAttribute("iWalk", new THREE.InstancedBufferAttribute(Float32Array.from(PEOPLE.flatMap((q) => [q.x, q.z, q.heading, q.speed])), 4));
  g.setAttribute("iBody", new THREE.InstancedBufferAttribute(Float32Array.from(PEOPLE.flatMap((q) => [q.h, q.phase, q.tone, q.bag])), 4));
  g.instanceCount = PEOPLE.length;
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { ...shared, uTime: uniforms.uTime }, side: THREE.DoubleSide,
    vertexShader: `attribute vec2 aPart; attribute vec4 iWalk, iBody; uniform float uTime; varying vec3 vWorld, vN; varying float vY; flat varying vec3 vWho;
      void main(){ float id=aPart.x, beat=(uTime*(0.55+iWalk.w*0.42)+iBody.y)*6.2831853, go=smoothstep(0.0,0.5,iWalk.w); vec3 p=position, n=normal;
        float w=0.0; if(abs(id)==1.0) w=sin(beat)*sign(id)*0.46*go; if(abs(id)==2.0) w=-sin(beat)*sign(id)*0.34*go+0.06; if(id==5.0){ p*=step(0.45,iBody.w); }
        float c=cos(w), s=sin(w); p.y-=aPart.y; p.xy=mat2(c,s,-s,c)*p.xy; n.xy=mat2(c,s,-s,c)*n.xy; p.y+=aPart.y+0.012*go*abs(cos(beat));
        p.x+=0.05*go*p.y*p.y; p*=iBody.x; p.xz*=0.94+0.16*iBody.z; float a=iWalk.z; mat2 R=mat2(cos(a),sin(a),-sin(a),cos(a)); p.xz=R*p.xz; n.xz=R*n.xz;
        p.xz+=iWalk.xy+vec2(cos(a),sin(a))*iWalk.w*uTime; vWorld=p; vN=n; vY=position.y; vWho=vec3(id,iBody.z,iBody.y); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.0); }`,
    fragmentShader: `varying vec3 vWorld, vN; varying float vY; flat varying vec3 vWho; ${AIR} ${HASH} ${PBR} ${SITE_LIGHT}
      void main(){ vec3 n=normalize(vN), V=normalize(cameraPosition-vWorld); n*=sign(dot(n,V)+1e-4);
        vec3 coat=vWho.y<0.45?vec3(0.012,0.012,0.015):vWho.y<0.65?vec3(0.022,0.026,0.045):vWho.y<0.82?vec3(0.075,0.055,0.036):vWho.y<0.92?vec3(0.16,0.15,0.135):vec3(0.10,0.018,0.016);
        vec3 a=abs(vWho.x)==1.0?vec3(0.013,0.013,0.018):vWho.x==3.0?vec3(0.32,0.19,0.13):vWho.x==4.0?vec3(0.008,0.006,0.005):vWho.x==5.0?vec3(0.035,0.024,0.018):coat;
        // 駅舎の側から暖色、頭の上から街灯
        vec3 c=a*(facadeAt(vWorld.xz)*(0.15+1.9*max(dot(n,normalize(vec3(0.0,0.35,-1.0))),0.0))+lampsAt(vWorld.xz)*(0.25+0.95*max(n.y+0.25,0.0))+envAt(n,1.0)*0.6)*mix(0.5,1.0,smoothstep(0.0,0.5,vY));
        c+=facadeAt(vWorld.xz)*0.05*pow(1.0-abs(dot(n,V)),3.0)*step(0.0,dot(-V,vec3(0.0,0.0,-1.0)));
        gl_FragColor=vec4(air(c,vWorld),1.0); }`,
  }));
  mesh.frustumCulled = false;
  // 足元の影。乾いた床なので像は映らず、接地の暗がりだけが落ちる
  const s = new THREE.InstancedBufferGeometry();
  s.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, -1, -1, 0, 1, 1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0, -1], 3));
  s.setAttribute("iWalk", g.attributes.iWalk);
  s.instanceCount = PEOPLE.length;
  const shadow = new THREE.Mesh(s, new THREE.ShaderMaterial({
    uniforms: { uTime: uniforms.uTime }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute vec4 iWalk; uniform float uTime; varying vec2 vQ; void main(){ vQ=position.xz; vec2 c=iWalk.xy+vec2(cos(iWalk.z),sin(iWalk.z))*iWalk.w*uTime; float back=step(vQ.y,0.0);
      vec2 o=vQ*vec2(0.42,mix(1.5,0.35,back)); gl_Position=projectionMatrix*viewMatrix*vec4(c.x+o.x,0.012,c.y+o.y,1.0); }`,
    fragmentShader: "varying vec2 vQ; void main(){ gl_FragColor=vec4(0.0,0.0,0.0,0.62*pow(max(1.0-length(vQ),0.0),1.3)); }",
  }));
  shadow.frustumCulled = false;
  shadow.renderOrder = 2;
  return [mesh, shadow];
}

export function createProps(uniforms, shared) {
  // 根元に埋めた灯りの器具
  const spots = new Sprites(PINE_LAMPS.length, uniforms);
  for (const [x, , z, p] of PINE_LAMPS) spots.push([x, 0.42, z], [2.6 * p, 2.0 * p, 1.2 * p], 0.07, { minPx: 0.6 });
  return [...createPines(uniforms, shared), ...createBollards(uniforms, shared), ...createBuses(uniforms, shared), ...createPeople(uniforms, shared), spots.mesh];
}
