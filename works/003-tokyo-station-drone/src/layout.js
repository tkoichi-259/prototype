// 街の寸法と配置。単位は m。原点は駅舎の正面の壁の足元（両ドームの中点）、+z が皇居側、+x が南。
// ビル群の形は PLATEAU から作った assets/ を読み、ここには自分で組む駅舎・線路・並木の数値を置く。
// Three.js に頼らない数値だけなので、描画・めり込みの検査・音の合成が同じ値を読める
import { mulberry32 } from "../../../shared/core/random.js";

export const DURATION = 26;
export const FPS = 60;

// 平面の寸法は PLATEAU の駅舎（LOD2）に合わせた。高さは作図上の値で、最後に rise を掛けて実測に揃える
export const STATION = {
  end: 136, // まっすぐな棟の端の |x|。南はここから 45 度折れて続く
  bend: 28, // 折れた先の長さ
  dome: 99, // ドームの中心の |x|
  domeZ: -10.4,
  depth: 20.75,
  pavilion: 17.5, // ドームの下の八角形の棟。中心から面まで
  apothem: 11, // ドーム本体
  portal: 13.6, // ドームの棟の玄関が張り出す z
  eave: 19.2,
  ridge: 25.4,
  finial: 52,
  rise: 0.878,
};

// 行幸通りの中心。駅の中央から 5 m ほど南に寄る
export const AVENUE = 5;

// 線路。z は中心。kind: null はドローンが通る空の線路
export const DECK = 7;
export const DECK_Z = [-216, -38.5];
export const TRACKS = [
  { z: -42.2, kind: "chuo", dir: 1, speed: 13, head: -270, cars: 10 },
  { z: -47, kind: "chuo", dir: -1, speed: 0, head: -96, cars: 9 },
  { z: -61.6, kind: "yamanote", dir: 1, speed: 19, head: -345, cars: 11 },
  { z: -77.3, kind: null },
  { z: -82.1, kind: "shinkansen", dir: 1, speed: 62, head: -1078, cars: 9 },
  { z: -96.6, kind: "shinkansen", dir: 1, speed: 0, head: 104, cars: 8 },
  { z: -101.4, kind: "shinkansen", dir: -1, speed: 9, head: 60, cars: 8 },
  { z: -116.6, kind: "shinkansen", dir: 1, speed: 0, head: 70, cars: 8 },
  { z: -121.4, kind: "shinkansen", dir: -1, speed: 24, head: 420, cars: 9 },
  { z: -141.4, kind: "shinkansen", dir: 1, speed: 0, head: 120, cars: 9 },
  { z: -161.4, kind: "yamanote", dir: -1, speed: 17, head: 330, cars: 11 },
  { z: -182, kind: "chuo", dir: 1, speed: 0, head: 80, cars: 9 },
];
export const CAR = {
  shinkansen: { length: 25, width: 3.4, height: 3.7 },
  chuo: { length: 20, width: 3, height: 3.7 },
  yamanote: { length: 20, width: 3, height: 3.7 },
};
// ホームの中心の z は、PLATEAU にあるホームの屋根の並びに合わせた
export const PLATFORMS = [-54.2, -69.4, -89.4, -109, -129, -149, -169.5, -190, -208].map((z) => ({ z, half: 3.6, x: z > -60 ? 118 : 190 }));
export const GANTRIES = [-262, -232, -202, -172, -142, -60, -30, 32, 62, 92, 122, 152, 182, 212, 242];
// 先頭の x。時刻だけで決まる
export const trainHead = (track, t) => track.head + track.dir * track.speed * t;

// PLATEAU を切り出した範囲（半径 1 km）の外側に置く、遠景だけのビル
export const FAR_BLOCKS = (() => {
  const random = mulberry32(2003);
  const list = [];
  for (let gx = -22; gx <= 22; gx++) {
    for (let gz = -22; gz <= 20; gz++) {
      const x = gx * 88 + random() * 14;
      const z = 60 + gz * 88 + random() * 14;
      const d = Math.hypot(x, z - 60);
      if (d < 1010 || d > 1900) continue;
      if (z > 300 && Math.abs(x) < z * 0.95 - 120) continue; // 皇居の森
      const h = 24 + random() ** 2.6 * 130;
      list.push({ x, z, w: 34 + random() * 30, d: 34 + random() * 30, h, style: Math.floor(random() * 4), lit: 0.25 + random() * 0.4, temp: random() });
    }
  }
  return list;
})();

// 冬枯れの並木。行幸通りの 4 列と、駅前広場の低い列。大きさと傾きをそろえない
export const CROSSING = [212, 243]; // 行幸通りを横切る通りの z
const crossing = (z) => z > CROSSING[0] && z < CROSSING[1];
export const TREE_KINDS = 5;
export const TREES = (() => {
  const random = mulberry32(77);
  const list = [];
  const kind = () => Math.floor(random() * TREE_KINDS);
  for (const x of [-31, -14, 14, 31]) {
    for (let z = 138; z < 330; z += 10.5) {
      if (crossing(z)) continue;
      list.push({ x: AVENUE + x + (random() - 0.5) * 0.5, z: z + (random() - 0.5) * 0.8, scale: 0.74 + random() * 0.38, turn: random() * Math.PI * 2, kind: kind(), lit: random() });
    }
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 8; i++) list.push({ x: side * (30 + i * 10 + random() * 3), z: 84 + (random() - 0.5) * 2, scale: 0.6 + random() * 0.24, turn: random() * Math.PI * 2, kind: kind(), lit: random() });
  }
  return list;
})();

// 街灯 [x, z, 高さ]
export const LAMPS = (() => {
  const list = [];
  for (const side of [-1, 1]) {
    for (let z = 143.2; z < 330; z += 21) if (!crossing(z)) list.push([AVENUE + side * 14, z, 4.6]);
    for (let z = 138; z < 330; z += 26) if (!crossing(z)) list.push([AVENUE + side * 36, z, 7.5]);
    for (let i = 0; i < 6; i++) list.push([side * 27.5, 24 + i * 11, 4.6]);
    for (let i = 0; i < 7; i++) list.push([side * (34 + i * 17), 101, 7.5]);
    for (let i = 0; i < 7; i++) list.push([side * (48 + i * 22), 132, 7.5]);
    for (let i = 0; i < 4; i++) list.push([side * (124 + i * 13), 30, 7.5]);
  }
  return list;
})();

// 煙突 [x, z]。棟の上に出る
export const CHIMNEYS = [22, 33.5, 60, 72, 119, 130].flatMap((x) => [[x, -6.4], [-x, -6.4]]);
// 玄関先のガラスの庇。x は中心、z は壁から先端まで、h は高さ
export const CANOPIES = [-1, 1].flatMap((s) => [
  { x: s * 28.2, z0: 0.6, z1: 5.4, half: 4.6, h: 3.5 },
  { x: s * STATION.dome, z0: STATION.portal + 0.5, z1: STATION.portal + 5, half: 6.2, h: 3.8 },
]);
// 駅前のロータリー。角の丸い長方形を車が回る
export const ROTARY = { x: 74, z: 48, hw: 34, hd: 20, r: 14 };
// 駅前を横切る通りの z
export const STREET = 116;

// めり込みの検査に使う立体（ビル群は別に、三角形そのものと比べる）。箱 [x0,x1,y0,y1,z0,z1] と、縦の円柱
export function colliders() {
  const boxes = [];
  const cylinders = [];
  const S = STATION;
  const k = S.rise;
  const add = (name, ...b) => boxes.push({ name, b });
  add("駅舎の両翼", -S.end - 0.9, S.end + 0.9, 0, (S.ridge + 0.5) * k, -S.depth - 1.1, 1.1);
  add("駅舎の南の折れた棟", S.end - 4, S.end + 22, 0, (S.ridge + 0.5) * k, -36, 1.1);
  add("中央棟", -17.6, 17.6, 0, 33.4 * k, -S.depth - 1.2, 4.6);
  add("車寄せ", -7.2, 7.2, 0, 12.6 * k, 2.5, 10.4);
  for (const [x, z] of CHIMNEYS) add("煙突", x - 1, x + 1, 0, 28.2 * k, z - 0.8, z + 0.8);
  for (const c of CANOPIES) add("ガラスの庇", c.x - c.half, c.x + c.half, 0, c.h + 0.5, c.z0, c.z1);
  for (const s of [-1, 1]) {
    add("中間の切妻", s * 47 - 5.8, s * 47 + 5.8, 0, 31.6 * k, -S.depth, 3.4);
    const x = s * S.dome;
    const at = { x, z: S.domeZ };
    cylinders.push({ name: "ドームの下の棟", ...at, r: 20.2, y0: 0, y1: 21.5 * k });
    cylinders.push({ name: "ドームの下の屋根", ...at, r: 15.5, y0: 0, y1: 25.6 * k });
    cylinders.push({ name: "ドーム", ...at, r: 13.6, y0: 0, y1: 34 * k });
    cylinders.push({ name: "ドームの肩", ...at, r: 9.6, y0: 0, y1: 38.5 * k });
    cylinders.push({ name: "ドームの頂塔", ...at, r: 4, y0: 0, y1: S.finial * k });
    add("ドームの玄関", x - 9.6, x + 9.6, 0, 33 * k, -4, S.portal + 2.2);
    cylinders.push({ name: "中央の角塔", x: s * 16.6, z: 1.6, r: 4.4, y0: 0, y1: 31.5 * k });
  }
  add("線路の高架", -900, 900, 0, DECK + 0.4, ...DECK_Z);
  for (const p of PLATFORMS) add("ホームの屋根", -p.x, p.x, 0, 13.7, p.z - p.half - 0.5, p.z + p.half + 0.5);
  for (const x of GANTRIES) {
    add("架線の梁", x - 0.4, x + 0.4, 15.4, 16.6, DECK_Z[0], DECK_Z[1]);
    for (const { z } of PLATFORMS) add("架線の柱", x - 0.4, x + 0.4, 0, 16.6, z - 0.4, z + 0.4);
  }
  for (const tr of TRACKS) if (tr.kind) add("架線", -900, 900, 12.7, 12.95, tr.z - 0.1, tr.z + 0.1);
  for (const t of TREES) {
    cylinders.push({ name: "並木の枝", x: t.x, z: t.z, r: 3.7 * t.scale, y0: 3.4 * t.scale, y1: 11.2 * t.scale });
    cylinders.push({ name: "並木の幹", x: t.x, z: t.z, r: 0.45, y0: 0, y1: 4 });
  }
  for (const [x, z, h] of LAMPS) cylinders.push({ name: "街灯", x, z, r: 0.7, y0: 0, y1: h + 0.5 });
  return { boxes, cylinders, trains: TRACKS.filter((t) => t.kind).map((track) => ({ name: `列車（z=${track.z}）`, track })) };
}

// 列車が時刻 t に占める箱
export function trainBox(track, t) {
  const c = CAR[track.kind];
  const head = trainHead(track, t);
  const tail = head - track.dir * track.cars * c.length;
  return [Math.min(head, tail), Math.max(head, tail), DECK, DECK + 0.95 + c.height, track.z - c.width / 2, track.z + c.width / 2];
}

// ビルの屋上に置く機械（冷却塔・設備の箱・柱）。PLATEAU の屋上の三角形の内側に収まる大きさで置く。
// 描画と、めり込みの検査の両方が読む
export function roofUnits(arrayBuffer) {
  const random = mulberry32(509);
  const list = [];
  readCity(arrayBuffer, (b, v, t, unit) => {
    if (b.h < 38) return;
    const roofs = [];
    for (let k = 0; k < t.length; k += 3) {
      const p = [0, 1, 2].map((i) => [0, 1, 2].map((c) => v[t[k + i] * 3 + c] * unit));
      const y = p[0][1];
      if (y < b.h * 0.6 || p.some((q) => Math.abs(q[1] - y) > 0.3)) continue;
      const sides = [0, 1, 2].map((i) => Math.hypot(p[(i + 1) % 3][0] - p[(i + 2) % 3][0], p[(i + 1) % 3][2] - p[(i + 2) % 3][2]));
      const around = sides[0] + sides[1] + sides[2];
      const area = Math.abs((p[1][0] - p[0][0]) * (p[2][2] - p[0][2]) - (p[2][0] - p[0][0]) * (p[1][2] - p[0][2])) / 2;
      const r = (2 * area) / around; // 内接円の半径。中心は辺の長さの重み付き平均
      if (r < 2.6) continue;
      roofs.push({ r, y, x: (sides[0] * p[0][0] + sides[1] * p[1][0] + sides[2] * p[2][0]) / around, z: (sides[0] * p[0][2] + sides[1] * p[1][2] + sides[2] * p[2][2]) / around });
    }
    roofs.sort((a, c) => c.r - a.r);
    for (const { r, x, y, z } of roofs.slice(0, 4)) {
      const s = Math.min(r * 0.62, 7);
      const tone = random();
      list.push({ x, y, z, w: s * (1.1 + random() * 0.5), d: s * (0.9 + random() * 0.4), h: 2.2 + random() * 2.6, tone });
      if (random() < 0.6) list.push({ x: x + s * 0.2, y, z, w: s * 0.5, d: s * 0.45, h: 4.2 + random() * 2.2, tone });
      if (b.h > 100 && random() < 0.45) list.push({ x: x - s * 0.3, y, z: z + s * 0.2, w: 0.3, d: 0.3, h: 9 + random() * 7, tone });
    }
  });
  return list;
}

// assets/plateau-tokyo-station.bin を開く。each(建物の目次, 頂点 Int16Array, 三角形 Uint16Array) を順に呼ぶ
export function readCity(arrayBuffer, each) {
  const length = new DataView(arrayBuffer).getUint32(0, true);
  const { unit, buildings } = JSON.parse(new TextDecoder().decode(new Uint8Array(arrayBuffer, 4, length)));
  const total = buildings.reduce((s, b) => s + b.v, 0);
  const vertices = new Int16Array(arrayBuffer, 4 + length, total * 3);
  const triangles = new Uint16Array(arrayBuffer, 4 + length + total * 6);
  let v = 0;
  let t = 0;
  for (const [i, b] of buildings.entries()) {
    each(b, vertices.subarray(v * 3, (v + b.v) * 3), triangles.subarray(t * 3, (t + b.t) * 3), unit, i);
    v += b.v;
    t += b.t;
  }
  return buildings;
}
