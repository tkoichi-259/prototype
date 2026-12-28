// 高層ビル群。形は PLATEAU の 3D 都市モデル、外装と窓の明かりは city-shader.js で描く
import * as THREE from "../../../shared/lib/three/three.module.min.js";
import { mulberry32 } from "../../../shared/core/random.js";
import { FAR_BLOCKS, readCity, roofUnits } from "./layout.js";
import { CITY_FRAG, CITY_VERT } from "./city-shader.js";

// 棟ごとの性格。kind 0 借り手の区画ごとに明暗が偏る棟 / 1 冷白光で高密度に光る棟 / 2 ほとんど消えた黒い硝子の棟
const CHARACTER = {
  "グラントウキョウ ノースタワー": { kind: 1, temp: 0.86, crown: 1 },
  "グラントウキョウ サウスタワー": { kind: 1, temp: 0.94, crown: 1 },
  "東京ミッドタウン八重洲": { kind: 0, temp: 0.7, crown: 0.5 },
  "JPタワー": { kind: 0, temp: 0.8, crown: 0 },
  "丸の内ビルディング": { kind: 0, temp: 0.55, crown: 0 },
  "新丸の内ビルディング": { kind: 2, temp: 0.6, crown: 0 },
  "丸の内トラストタワー本館": { kind: 0, temp: 0.35, crown: 0 },
  "サピアタワー": { kind: 2, temp: 0.7, crown: 0.6 },
  "丸の内パークビルディング": { kind: 0, temp: 0.6, crown: 0 },
  "東京ビルTOKIA": { kind: 2, temp: 0.3, crown: 0 },
  "丸の内北口の高層ビル": { kind: 2, temp: 0.75, crown: 0 },
  "日本工業倶楽部会館・三菱UFJ信託銀行本店": { kind: 0, temp: 0.75, crown: 0 },
};

export async function loadCity() {
  const response = await fetch(new URL("../assets/plateau-tokyo-station.bin", import.meta.url));
  if (!response.ok) throw new Error(`都市モデルを読めない: ${response.status}`);
  return response.arrayBuffer();
}

export function createCity(data, shared) {
  const random = mulberry32(88);
  const units = roofUnits(data);
  let count = (FAR_BLOCKS.length + units.length) * 30;
  readCity(data, (b) => { count += b.t * 3; });
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const look = new Float32Array(count * 4);
  const size = new Float32Array(count * 3);
  const beacons = [];
  let i = 0;
  const corner = (p, n, l, h, crown, kind = 0) => {
    position.set(p, i * 3);
    normal.set(n, i * 3);
    look.set(l, i * 4);
    size.set([h, crown, kind], i * 3);
    i++;
  };
  readCity(data, (b, v, t, unit) => {
    const seed = random();
    const style = b.style ?? [0, 0, 1, 2, 3][Math.floor(random() * 5)];
    const own = CHARACTER[b.name];
    const draw = random();
    const kind = own?.kind ?? (b.h > 60 ? (draw < 0.24 ? 1 : draw < 0.62 ? 2 : 0) : draw < 0.6 ? 2 : 0);
    const l = [seed, style, 0.26 + random() * 0.4, own?.temp ?? random()];
    const crown = own?.crown ?? (b.h > 80 && random() < 0.22 ? 0.5 : 0);
    const at = (k) => [v[k * 3] * unit, v[k * 3 + 1] * unit, v[k * 3 + 2] * unit];
    for (let k = 0; k < t.length; k += 3) {
      const [p, q, r] = [at(t[k]), at(t[k + 1]), at(t[k + 2])];
      const a = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
      const c = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const n = [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]];
      const length = Math.hypot(...n) || 1;
      for (const point of [p, q, r]) corner(point, n.map((x) => x / length), l, b.h, crown, kind);
    }
    // 屋上の四隅あたりに航空障害灯
    if (b.h > 92) {
      const found = [null, null, null, null];
      for (let k = 0; k < b.v; k++) {
        const p = at(k);
        if (p[1] < b.h - 12) continue;
        [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([sx, sz], j) => {
          const score = p[0] * sx + p[2] * sz;
          if (!found[j] || score > found[j].score) found[j] = { score, p };
        });
      }
      for (const { p } of found.filter(Boolean)) beacons.push([p[0], p[1] + 1.2, p[2]]);
    }
  });
  const sides = [[0, 0, 1], [1, 0, 0], [0, 0, -1], [-1, 0, 0], [0, 1, 0]];
  const block = (b, l, y0, size, crown, kind) => {
    for (const n of sides) {
      const flat = n[1] === 1;
      const u = flat ? [1, 0, 0] : [n[2], 0, -n[0]];
      const w = flat ? [0, 0, -1] : [0, 1, 0];
      for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
        const q = [0, 1, 2].map((k) => n[k] + u[k] * a + w[k] * c);
        corner([b.x + (q[0] * b.w) / 2, y0 + (q[1] + 1) * 0.5 * b.h, b.z + (q[2] * b.d) / 2], n, l, size, crown, kind);
      }
    }
  };
  for (const b of FAR_BLOCKS) {
    block(b, [random(), b.style, b.lit, b.temp], 0, b.h, 0, b.lit < 0.4 ? 2 : b.lit < 0.56 ? 0 : 1);
    if (b.h > 92) beacons.push([b.x, b.h + 1, b.z]);
  }
  // 屋上の機械。外装の番号 4 で、高さの欄には屋上の面の高さを入れる
  for (const b of units) block(b, [b.tone, 4, 0, 0], b.y, b.y, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  g.setAttribute("aLook", new THREE.BufferAttribute(look, 4));
  g.setAttribute("aSize", new THREE.BufferAttribute(size, 3));
  // 都市モデルには裏返った面もあるので両面を描く
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...shared }, vertexShader: CITY_VERT, fragmentShader: CITY_FRAG, side: THREE.DoubleSide }));
  mesh.frustumCulled = false;
  return { mesh, beacons };
}
