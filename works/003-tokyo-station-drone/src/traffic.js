// 車の流れ。道筋は、PLATEAU で建物の無い帯を調べて決めた。位置は時刻だけから求まる
import { mulberry32 } from "../../../shared/core/random.js";
import { ROTARY, STREET, DURATION } from "./layout.js";
import { flight } from "./flight.js";
import { TAXI_ROW } from "./scatter.js";

const ring = (() => {
  const { hw, hd, r, z } = ROTARY;
  const points = [];
  for (const [sx, sz, a] of [[1, -1, -90], [1, 1, 0], [-1, 1, 90], [-1, -1, 180]]) {
    for (let k = 0; k <= 6; k++) {
      const q = ((a + k * 15) * Math.PI) / 180;
      points.push([sx * (hw - r) + Math.cos(q) * r, z + sz * (hd - r) + Math.sin(q) * r]);
    }
  }
  return [...points, points[0]];
})();

// lanes は進む向きの右へのずれ。日本は左側通行なので、両方向の道では負の側を走る
const both = (points, lanes, speed, gap) => [
  { points, lanes: lanes.map((l) => -l), speed, gap },
  { points: [...points].reverse(), lanes: lanes.map((l) => -l), speed, gap },
];
export const ROADS = [
  // 行幸通り。日比谷通りから入って駅前で折れる
  { points: [[-660, 354], [-17.5, 354], [-17.5, STREET - 2], [-660, STREET - 6]], lanes: [-3, 3], speed: 15, gap: 24 },
  { points: [[660, STREET + 6], [27.5, STREET + 2], [27.5, 342], [660, 342]], lanes: [-3, 3], speed: 15, gap: 24 },
  ...both([[-660, STREET], [660, STREET]], [2.6, 7.4], 14, 30),
  ...both([[-660, 227.5], [660, 227.5]], [3], 9, 34),
  ...both([[-660, 348], [660, 348]], [4, 8, 12], 17, 26),
  // 外堀通り
  ...both([[-660, -404], [-340, -358], [-140, -325], [40, -300], [210, -263], [395, -240], [660, -196]], [2.5, 6, 9.5], 15, 24),
  // 八重洲通り
  ...both([[24, -304], [60, -450], [95, -600], [118, -760]], [3, 7], 14, 26),
  ...both([[-660, -700], [-100, -595], [100, -560], [500, -485], [660, -455]], [3, 7], 14, 28),
  ...both([[285, 112], [285, 345]], [3], 11, 30),
  ...both([[-355, 112], [-355, 345]], [3, 7], 12, 28),
  ...both([[430, -230], [430, 345]], [3, 7], 13, 28),
  ...[-1, 1].map((s) => ({ points: ring.map(([x, z]) => [x + s * ROTARY.x, z]), lanes: [-2.2, 2.2], speed: 6.5, gap: 17, loop: true })),
  // 駅舎の前で客を待つタクシーの列。末尾に足すのは、上の道の車の乱数を変えないため
  ...[-1, 1].map((s) => ({ points: [[s * TAXI_ROW.x0, TAXI_ROW.z], [s * TAXI_ROW.x1, TAXI_ROW.z]], lanes: [0], speed: 0, gap: 11.5, parked: true })),
].map((road) => {
  const at = [0];
  for (let i = 1; i < road.points.length; i++) at.push(at[i - 1] + Math.hypot(road.points[i][0] - road.points[i - 1][0], road.points[i][1] - road.points[i - 1][1]));
  return { ...road, at, length: at.at(-1) };
});

const wrap = (x, n) => ((x % n) + n) % n;
function centre({ points, at, length, loop }, s) {
  const q = loop ? wrap(s, length) : s;
  let i = 0;
  while (i < at.length - 2 && q > at[i + 1]) i++;
  const f = (q - at[i]) / (at[i + 1] - at[i]);
  return [points[i][0] + (points[i + 1][0] - points[i][0]) * f, points[i][1] + (points[i + 1][1] - points[i][1]) * f];
}

// 角は前後の 2 点の平均で丸める
export function roadPoint(road, s, offset) {
  const reach = road.loop ? 1.5 : 7;
  const [a, b] = [centre(road, s - reach), centre(road, s + reach)];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [dx, dz] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  return { x: (a[0] + b[0]) / 2 - dz * offset, z: (a[1] + b[1]) / 2 + dx * offset, dx, dz };
}
export const carAt = (car, t) => roadPoint(car.road, wrap(car.start + car.speed * t, car.road.length), car.lane);

export const CAR_SIZE = { length: 4.6, width: 1.8, height: 1.5 };
// カメラの通り道に重なる車は、はじめから置かない
export const carGap = (car, p, t) => {
  const c = carAt(car, t);
  return Math.hypot(Math.max(0, Math.hypot(c.x - p.x, c.z - p.z) - CAR_SIZE.length / 2), Math.max(0, p.y - CAR_SIZE.height));
};
export const CARS = (() => {
  const random = mulberry32(405);
  const path = Array.from({ length: DURATION * 60 + 1 }, (_, i) => [flight(i / 60), i / 60]);
  const low = path.filter(([p]) => p.y < 6);
  const list = [];
  for (const road of ROADS) {
    for (const lane of road.lanes) {
      const speed = road.speed * (0.88 + random() * 0.24); // 車線の中は同じ速さ。追い越しで重ならない
      for (let s = random() * road.gap; s < road.length - 6; s += road.gap * (0.45 + random() * 1.25)) {
        const car = { road, lane, speed, start: s, paint: random(), taxi: random() < 0.3 || Boolean(road.parked) };
        if (low.every(([p, t]) => carGap(car, p, t) > (p.z > 325 ? 7 : 1.3))) list.push(car);
      }
    }
  }
  return list;
})();

// 道の両脇の街灯。駅前と行幸通りは layout.js の LAMPS にあるので除く
export const ROAD_LAMPS = (() => {
  const list = [];
  for (const [i, road] of ROADS.entries()) {
    if (road.loop || road.parked || i < 2 || i % 2) continue;
    const side = Math.max(...road.lanes.map(Math.abs)) + 4.5;
    for (let s = 12; s < road.length; s += 29) {
      for (const o of [-side, side]) {
        const { x, z } = roadPoint(road, s, o);
        if (z > 0 && z < 340 && Math.abs(x) < 215) continue;
        list.push([x, z, 9]);
      }
    }
  }
  return list;
})();
