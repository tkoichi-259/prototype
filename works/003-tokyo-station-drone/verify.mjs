// カメラが建物（PLATEAU の三角形そのもの）・駅舎・木・列車・広場の小物・車・歩く人にめり込まないかを、1/480 秒ごとに数値で調べる。
//   node works/003-tokyo-station-drone/verify.mjs
import { readFileSync } from "node:fs";
import { colliders, readCity, roofUnits, trainBox, DURATION } from "./src/layout.js";
import { flight, velocity } from "./src/flight.js";
import { CARS, carGap } from "./src/traffic.js";
import { PEOPLE, personGap, scatterColliders } from "./src/scatter.js";

const NEEDED = 0.9; // これより近づいたら不合格（m）。描画の手前の限界 0.25 m より十分に大きい
const { boxes, cylinders, trains } = colliders();
const extra = scatterColliders();
boxes.push(...extra.boxes);
cylinders.push(...extra.cylinders);
const outside = (v, a, b) => Math.max(a - v, 0, v - b);
const boxGap = ([x0, x1, y0, y1, z0, z1], p) => Math.hypot(outside(p.x, x0, x1), outside(p.y, y0, y1), outside(p.z, z0, z1));
const cylinderGap = (c, p) => Math.hypot(Math.max(0, Math.hypot(p.x - c.x, p.z - c.z) - c.r), outside(p.y, c.y0, c.y1));

const near = new Map();
const note = (name, gap, t) => {
  if (!near.has(name) || gap < near.get(name).gap) near.set(name, { gap, t });
};
// PLATEAU のビル群。20 m の升目に三角形を振り分け、近くの升だけを厳密に測る
const CELL = 20;
const cells = new Map();
const file = readFileSync(new URL("./assets/plateau-tokyo-station.bin", import.meta.url));
const city = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
for (const { x, y, z, w, d, h } of roofUnits(city)) boxes.push({ name: "屋上の機械", b: [x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2] });
readCity(city, (b, v, t, unit) => {
  const name = b.name ?? "街のビル（PLATEAU）";
  for (let i = 0; i < t.length; i += 3) {
    const p = [0, 1, 2].map((k) => [0, 1, 2].map((c) => v[t[i + k] * 3 + c] * unit));
    const range = [0, 1, 2].map((c) => [Math.min(p[0][c], p[1][c], p[2][c]), Math.max(p[0][c], p[1][c], p[2][c])].map((q) => Math.floor(q / CELL)));
    for (let x = range[0][0]; x <= range[0][1]; x++) for (let y = range[1][0]; y <= range[1][1]; y++) for (let z = range[2][0]; z <= range[2][1]; z++) {
      const key = `${x},${y},${z}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push({ name, p });
    }
  }
});
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// 点と三角形の最短距離（辺と頂点の領域に分けて解く）
function triangleGap([a, b, c], p) {
  const [ab, ac, ap] = [sub(b, a), sub(c, a), sub(p, a)];
  const at = (v, w) => Math.hypot(...ap.map((q, i) => q - ab[i] * v - ac[i] * w));
  const [d1, d2] = [dot(ab, ap), dot(ac, ap)];
  if (d1 <= 0 && d2 <= 0) return at(0, 0);
  const bp = sub(p, b);
  const [d3, d4] = [dot(ab, bp), dot(ac, bp)];
  if (d3 >= 0 && d4 <= d3) return at(1, 0);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return at(d1 / (d1 - d3), 0);
  const cp = sub(p, c);
  const [d5, d6] = [dot(ab, cp), dot(ac, cp)];
  if (d6 >= 0 && d5 <= d6) return at(0, 1);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return at(0, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return at(1 - w, w);
  }
  const s = 1 / (va + vb + vc);
  return at(vb * s, vc * s);
}
let turn = { v: 0 };
for (let i = 0; i <= DURATION * 60; i++) {
  const p = flight(i / 60);
  if (p.y < 8) for (const car of CARS) note(car.road.parked ? "客待ちのタクシー" : "車", carGap(car, p, i / 60), i / 60);
  for (const q of PEOPLE) note("歩く人", personGap(q, p, i / 60), i / 60);
}
for (let i = 0; i <= DURATION * 480; i++) {
  const t = i / 480;
  const p = flight(t);
  note("地面", p.y, t);
  const w = (Math.abs(flight(t + 1e-3).yaw - flight(t - 1e-3).yaw) / 2e-3) * (180 / Math.PI);
  if (w > turn.v) turn = { v: w, t };
  for (const { name, b } of boxes) note(name, boxGap(b, p), t);
  for (const c of cylinders) note(c.name, cylinderGap(c, p), t);
  const q = [p.x, p.y, p.z];
  const [cx, cy, cz] = q.map((c) => Math.floor(c / CELL));
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
    for (const f of cells.get(`${cx + x},${cy + y},${cz + z}`) ?? []) note(f.name, triangleGap(f.p, q), t);
  }
  for (const { name, track } of trains) note(name, boxGap(trainBox(track, t), p), t);
}
const rows = [...near].sort((a, b) => a[1].gap - b[1].gap);
console.log("近づいた順（m / 秒）");
const ADDED = ["歩く人", "松", "植え込み", "車止め", "バス", "客待ちのタクシー", "ガラスの庇", "屋上の機械", "煙突", "車寄せ", "並木の枝", "並木の幹"];
for (const [name, { gap, t }] of rows.filter(([name], i) => i < 18 || ADDED.includes(name))) console.log(`  ${gap.toFixed(2).padStart(7)}  ${t.toFixed(2).padStart(5)}s  ${name}`);
console.log(`旋回の最大 ${turn.v.toFixed(0)} 度/秒（${turn.t.toFixed(2)}s）`);
const speed = (t) => (Math.hypot(...velocity(t)) * 3.6).toFixed(0);
console.log(`速さ（km/h） ${Array.from({ length: DURATION }, (_, i) => `${i}s:${speed(i + 0.5)}`).join(" ")}`);
const bad = rows.filter(([, v]) => v.gap < NEEDED).map(([name]) => name);
if (bad.length) {
  console.error(`NG   近すぎる: ${bad.join(", ")}`);
  process.exit(1);
}
console.log(`OK   めり込み 0 件（どの立体からも ${NEEDED} m 以上離れている）`);
