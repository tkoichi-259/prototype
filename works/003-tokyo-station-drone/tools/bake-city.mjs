// fetch-plateau.mjs で落としたタイルから、東京駅を原点とする軽い 1 ファイルを作る。
//   DRACO_DIR=<draco3d を入れたフォルダ> node tools/bake-city.mjs <タイルのフォルダ> assets/plateau-tokyo-station.bin
// 中身: [Uint32 目次の長さ][目次 JSON][建物ごとの頂点 Int16×3（5 cm 刻み）][建物ごとの三角形 Uint16×3]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readTile, localFrame } from "./b3dm.mjs";

const [dir, out] = process.argv.slice(2);
const RADIUS = 1000;
const NEAR = 440; // ここまでは 5 cm 刻み、外は 1.5 m 刻みに丸めて細部を落とす
const UNIT = 0.05;

// 駅舎の LOD2 から割り出した座標系。原点は両ドームの中点で正面の壁の足元、+x が南、+z が皇居側
const enu = localFrame(139.7664, 35.6812, 0);
const SOUTH = [-0.29070219, -0.95681358];
const WEST = [-0.95681358, 0.29070219];
const ORIGIN = { x: -9.99, z: 44.92, y: 39.9 };
const place = (p) => {
  const [e, n, h] = enu(p);
  return [e * SOUTH[0] + n * SOUTH[1] - ORIGIN.x, h - ORIGIN.y, e * WEST[0] + n * WEST[1] - ORIGIN.z];
};

// 自分で作り込むもの（駅舎・ホームの屋根・広場の小さな設備）は除く
const STATION = "bldg_6af58cef";
const skip = ({ id, x, z, top }) => id.startsWith(STATION) || (top < 27 && Math.abs(x) < 320 && z < -14 && z > -221) || (top < 14 && Math.abs(x) < 158 && z >= -14 && z < 131);

// 名のある建物の外装。style 0 格子 / 1 横連窓 / 2 縦の柱 / 3 全面ガラス、temp 0 電球色〜1 昼白色
const HEROES = {
  a98349a1: { name: "丸の内ビルディング", style: 2, lit: 0.66, temp: 0.25, crown: 1 },
  "104b6adf": { name: "新丸の内ビルディング", style: 3, lit: 0.64, temp: 0.4, crown: 1 },
  f0028aa3: { name: "JPタワー", style: 3, lit: 0.62, temp: 0.62, crown: 1 },
  b5b4d7d4: { name: "グラントウキョウ ノースタワー", style: 3, lit: 0.66, temp: 0.5, crown: 1 },
  cbea6733: { name: "グラントウキョウ サウスタワー", style: 3, lit: 0.66, temp: 0.55, crown: 1 },
  "25d370de": { name: "東京ミッドタウン八重洲", style: 3, lit: 0.6, temp: 0.7, crown: 1 },
  "69c213d2": { name: "丸の内トラストタワー本館", style: 1, lit: 0.6, temp: 0.5, crown: 0.7 },
  "66be0e64": { name: "丸の内パークビルディング", style: 2, lit: 0.6, temp: 0.3, crown: 0.7 },
  cf4452eb: { name: "サピアタワー", style: 3, lit: 0.6, temp: 0.6, crown: 0.6 },
  "5d5dd52d": { name: "東京ビルTOKIA", style: 1, lit: 0.6, temp: 0.4, crown: 0.6 },
  f3aeec04: { name: "日本工業倶楽部会館・三菱UFJ信託銀行本店", style: 3, lit: 0.6, temp: 0.5, crown: 0.6 },
  df8321c4: { name: "丸の内北口の高層ビル", style: 3, lit: 0.6, temp: 0.35, crown: 0.8 },
};

// 同じ建物が粗いタイルにも入っているので、三角形の多いほうを採る
const best = new Map();
for (const t of JSON.parse(readFileSync(join(dir, "tiles.json"), "utf8"))) {
  for (const b of readTile(join(dir, t.file))) if (!(best.get(b.id)?.points.length >= b.points.length)) best.set(b.id, b);
}

const index = [];
const vertices = [];
const triangles = [];
for (const [id, b] of [...best].sort((a, c) => (a[0] < c[0] ? -1 : 1))) {
  const p = b.points.map(place);
  const [x, z] = [0, 2].map((k) => p.reduce((s, q) => s + q[k], 0) / p.length);
  const top = p.reduce((m, q) => Math.max(m, q[1]), -Infinity);
  const distance = Math.hypot(x, z - 60);
  if (distance > RADIUS || top < 4 || skip({ id, x, z, top })) continue;
  const far = distance > NEAR;
  if (far && top < 9) continue;
  const grid = far ? 1.5 : UNIT;
  const seen = new Map();
  const list = [];
  const tri = [];
  const snap = (q) => q.map((c) => Math.round((Math.round(c / grid) * grid) / UNIT));
  const vertex = (q) => {
    const key = q.join();
    if (!seen.has(key)) {
      seen.set(key, list.length);
      list.push(q);
    }
    return seen.get(key);
  };
  const done = new Set();
  for (let i = 0; i < p.length; i += 3) {
    const [a, c, d] = [p[i], p[i + 1], p[i + 2]];
    const u = c.map((v, k) => v - a[k]);
    const w = d.map((v, k) => v - a[k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const area = Math.hypot(...n);
    if (area < 1e-4 || (n[1] / area < -0.9 && Math.max(a[1], c[1], d[1]) < 3)) continue; // 地面に接した底
    const s = [a, c, d].map((q) => snap([q[0], Math.max(q[1], 0), q[2]]));
    if (new Set(s.map((q) => q.join())).size < 3) continue;
    const v = s.map(vertex);
    const key = [...v].sort((g, h) => g - h).join();
    if (done.has(key)) continue;
    done.add(key);
    tri.push(...v);
  }
  if (!tri.length || list.length > 65535) continue;
  const hero = Object.entries(HEROES).find(([k]) => id.startsWith(`bldg_${k}`))?.[1];
  index.push({ v: list.length, t: tri.length / 3, h: Math.round(top), ...hero });
  vertices.push(...list.flat());
  triangles.push(...tri);
}
const head = Buffer.from(JSON.stringify({
  source: "国土交通省 Project PLATEAU 3D都市モデル（東京都千代田区・中央区 2025年度 建築物モデル LOD2）を加工して作成",
  license: "CC BY 4.0", unit: UNIT, buildings: index,
}));
const padded = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, 32)]);
const length = Buffer.alloc(4);
length.writeUInt32LE(padded.length);
writeFileSync(out, Buffer.concat([length, padded, Buffer.from(Int16Array.from(vertices).buffer), Buffer.from(Uint16Array.from(triangles).buffer)]));
console.log(`${index.length} 棟 / 頂点 ${vertices.length / 3} / 三角形 ${triangles.length / 3} / ${((4 + padded.length + vertices.length * 2 + triangles.length * 2) / 1e6).toFixed(2)} MB`);
console.log("名前を付けた建物:", index.filter((b) => b.name).map((b) => `${b.name} ${b.h} m`).join(" / "));
