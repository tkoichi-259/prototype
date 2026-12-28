// 音の合成に渡す飛行の記録。映像と同じ式から取り出すので、音と絵がずれない
import { DURATION, TRACKS, CAR, trainHead } from "../src/layout.js";
import { flight, velocity } from "../src/flight.js";

const RATE = 120;
const passing = TRACKS.find((t) => t.kind === "shinkansen" && t.speed > 50);
const length = passing.cars * CAR.shinkansen.length;
const rows = Array.from({ length: DURATION * RATE + 1 }, (_, i) => {
  const t = i / RATE;
  const p = flight(t);
  const v = velocity(t);
  // 列車の先頭がカメラを通り過ぎてからの距離。length を超えたら最後尾も通過している
  const passed = passing.dir * (trainHead(passing, t) - p.x);
  return [Math.hypot(...v), v[1], p.roll, p.y, passed, Math.hypot(p.y - 9, p.z - passing.z)].map((x) => Number(x.toFixed(4)));
});
console.log(JSON.stringify({ rate: RATE, length, rows }));
