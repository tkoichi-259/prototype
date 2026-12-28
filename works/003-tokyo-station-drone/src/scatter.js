// 広場の小物と人の配置。カメラの通り道に近すぎる物は、はじめから置かない。
// 数値だけなので、描画とめり込みの検査（verify.mjs）が同じ値を読む
import { mulberry32 } from "../../../shared/core/random.js";
import { AVENUE, DURATION, LAMPS, ROTARY, STREET, TREES } from "./layout.js";
import { flight } from "./flight.js";

const path = Array.from({ length: DURATION * 60 + 1 }, (_, i) => [flight(i / 60), i / 60]);
const low = path.filter(([p]) => p.y < 9);
const outside = (v, a, b) => Math.max(a - v, 0, v - b);
export const postGap = (x, z, r, h, p) => Math.hypot(Math.max(0, Math.hypot(p.x - x, p.z - z) - r), Math.max(0, p.y - h));
const clear = (x, z, r, h, gap) => low.every(([p]) => postGap(x, z, r, h, p) > gap);

// 中央の車寄せの前に植わる松。高さと枝ぶりをそろえない
export const PINES = [[-4.9, 12.2, 2.5], [4.7, 12.0, 2.6], [-8.4, 12.7, 4.3], [9.1, 12.6, 4.0], [-12.6, 11.9, 3.1], [13.2, 12.4, 3.4], [-16.4, 12.8, 4.5], [17.2, 12.0, 3.7]]
  .map(([x, z, h], i) => ({ x, z, h, turn: i * 2.4 + 0.7, seed: 100 + i, r: h * 0.46 }));
// 松の足元の植え込みを囲む低い石 [x0, x1, z0, z1]
export const BEDS = [[-19, -3.3, 11, 14.2], [3.3, 19, 11, 14.2]];
export const BED_HEIGHT = 0.38;

// 銀色の車止め。列の中では鎖でつなぐ
export const BOLLARD = { r: 0.06, h: 0.86 };
export const BOLLARD_ROWS = (() => {
  const rows = [];
  const line = (n, at) => {
    let row = [];
    for (let i = 0; i < n; i++) {
      const [x, z] = at(i);
      if (clear(x, z, BOLLARD.r, BOLLARD.h, 1.2)) row.push([x, z]);
      else if (row.length) {
        rows.push(row);
        row = [];
      }
    }
    if (row.length) rows.push(row);
  };
  for (const s of [-1, 1]) {
    line(28, (i) => [s * 19.7, 21 + i * 3]);
    line(17, (i) => [s * (31 + i * 2.2), STREET - 11.4]);
    line(18, (i) => [s * (82.5 + i * 2.2), STREET - 11.4]);
    line(30, (i) => [AVENUE + s * (30.5 + i * 2.2), STREET + 11.4]);
    line(6, (i) => [AVENUE + s * (1.4 + i * 2.6), STREET + 18.6]);
  }
  return rows;
})();

export const BUS = { length: 10.4, width: 2.48, height: 3.05 };
export const BUSES = [[-90, 0.1], [-70, 0.7], [57, 0.35], [76.5, 0.9]].map(([x, tone]) => ({ x, z: 74.7, tone, dir: 1 }));
export const TAXI_ROW = { x0: 52, x1: 96, z: 21.4 };

// 歩く人。まっすぐ、時刻だけで決まる位置を歩く
export const PERSON = { r: 0.32 };
export const personAt = (q, t) => ({ x: q.x + q.vx * t, z: q.z + q.vz * t });
export const personGap = (q, p, t) => {
  const c = personAt(q, t);
  return postGap(c.x, c.z, PERSON.r, q.h, p);
};
export const PEOPLE = (() => {
  const random = mulberry32(911);
  const list = [];
  const blocked = (x, z) => {
    if (LAMPS.some(([a, b]) => Math.hypot(a - x, b - z) < 0.7) || TREES.some((t) => Math.hypot(t.x - x, t.z - z) < 0.9)) return true;
    if (BEDS.some(([x0, x1, z0, z1]) => outside(x, x0 - 0.4, x1 + 0.4) === 0 && outside(z, z0 - 0.4, z1 + 0.4) === 0)) return true;
    // 車道と、車回しの内側
    const lane = Math.abs(Math.abs(x - AVENUE) - 22.5) < 6.6 && z > STREET - 10;
    const loop = Math.abs(Math.abs(x) - ROTARY.x) < ROTARY.hw + 6 && z > 19 && z < 78;
    return lane || loop || Math.abs(z - STREET) < 10.6 || (z > 220 && z < 236) || z > 329;
  };
  // 1 人・2 人連れ・3 人連れ。still は立ち止まっている人
  const group = (x, z, heading, speed, count) => {
    for (let i = 0; i < count; i++) {
      const q = {
        x: x - Math.sin(heading) * i * 0.62 + random() * 0.15, z: z + Math.cos(heading) * i * 0.62 + random() * 0.15,
        heading: speed ? heading : heading + (random() - 0.5) * 2, speed, h: 1.55 + random() * 0.27, phase: random(), tone: random(), bag: random(),
      };
      q.vx = Math.cos(heading) * speed;
      q.vz = Math.sin(heading) * speed;
      const walks = Array.from({ length: 14 }, (_, k) => personAt(q, k * 2));
      if (walks.some((c) => blocked(c.x, c.z))) continue;
      if (low.some(([p, t]) => personGap(q, p, t) < 1.6)) continue;
      list.push(q);
    }
  };
  const crowd = (n, x0, x1, z0, z1, along) => {
    for (let i = 0; i < n; i++) {
      const heading = along === null ? random() * Math.PI * 2 : along + (random() < 0.5 ? Math.PI : 0) + (random() - 0.5) * 0.35;
      group(x0 + random() * (x1 - x0), z0 + random() * (z1 - z0), heading, random() < 0.24 ? 0 : 0.95 + random() * 0.55, random() < 0.34 ? 2 : random() < 0.1 ? 3 : 1);
    }
  };
  crowd(46, -130, 130, 3.5, 9, 0);
  crowd(34, -20, 20, 16, 100, null);
  crowd(26, -112, 112, 78, 104, 0);
  crowd(46, -9, 19, 136, 325, Math.PI / 2);
  crowd(12, -38, 48, 129, 134, 0);
  crowd(14, -36, 46, 138, 325, Math.PI / 2);
  // 記念写真を撮って立ち止まる人たち
  for (const [x, z, k] of [[-6, 24, 3], [5, 31, 2], [2.4, 20.5, 2], [-13, 40, 2], [12, 52, 3], [3, 66, 2], [-3, 149, 2], [11, 158, 2]]) group(x, z, random() * 6, 0, k);
  return list;
})();

export function scatterColliders() {
  const boxes = [];
  const cylinders = [];
  for (const p of PINES) cylinders.push({ name: "松", x: p.x, z: p.z, r: p.r + 0.25, y0: 0, y1: p.h + 0.55 });
  for (const [x0, x1, z0, z1] of BEDS) boxes.push({ name: "植え込み", b: [x0, x1, 0, 0.9, z0, z1] });
  for (const [x, z] of BOLLARD_ROWS.flat()) cylinders.push({ name: "車止め", x, z, r: BOLLARD.r, y0: 0, y1: BOLLARD.h });
  for (const b of BUSES) boxes.push({ name: "バス", b: [b.x - BUS.length / 2, b.x + BUS.length / 2, 0, BUS.height, b.z - BUS.width / 2, b.z + BUS.width / 2] });
  return { boxes, cylinders };
}
