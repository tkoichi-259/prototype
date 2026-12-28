// PLATEAU の 3D Tiles（建築物モデル LOD2・テクスチャなし）から、東京駅の周りのタイルだけを落とす。
//   node tools/fetch-plateau.mjs <保存先フォルダ>
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const HOST = "https://assets.cms.plateau.reearth.io/assets";
export const SETS = {
  chiyoda: `${HOST}/72/e900e5-938c-4376-a9de-a124b270880c/13101_chiyoda-ku_pref_2025_citygml_1_op_bldg_3dtiles_13101_chiyoda-ku_lod2_no_texture/tileset.json`,
  chuo: `${HOST}/92/43303e-6eb5-44ad-b65f-e21e63bdf98a/13102_chuo-ku_pref_2025_citygml_1_op_bldg_3dtiles_13102_chuo-ku_lod2_no_texture/tileset.json`,
};
const CENTRE = { lon: 139.7664, lat: 35.6812 }; // 丸の内駅舎の中央あたり
const RADIUS = 1000; // m

const out = process.argv[2];
if (!out) throw new Error("保存先を渡す");
mkdirSync(out, { recursive: true });
const get = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r;
};

const RAD = Math.PI / 180;
const perLat = 111000;
const perLon = perLat * Math.cos(CENTRE.lat * RAD);
function touches({ region }) {
  if (!region) return true;
  const [w, s, e, n] = region.map((v) => v / RAD);
  const dx = Math.max(w - CENTRE.lon, 0, CENTRE.lon - e) * perLon;
  const dy = Math.max(s - CENTRE.lat, 0, CENTRE.lat - n) * perLat;
  return Math.hypot(dx, dy) < RADIUS;
}

const list = [];
for (const [set, url] of Object.entries(SETS)) {
  const visit = async (tile, base, transform) => {
    if (!touches(tile.boundingVolume)) return;
    if (tile.transform) transform = [...transform, tile.transform];
    const uri = tile.content?.uri ?? tile.content?.url;
    const refine = tile.children?.length > 0;
    if (uri?.endsWith(".json")) {
      const next = new URL(uri, base).href;
      await visit((await (await get(next)).json()).root, next, transform);
    } else if (uri) list.push({ set, url: new URL(uri, base).href, leaf: !refine, error: tile.geometricError, region: tile.boundingVolume.region, transform });
    for (const child of tile.children ?? []) await visit(child, base, transform);
  };
  const tileset = await (await get(url)).json();
  console.log(set, JSON.stringify({ asset: tileset.asset, extensionsUsed: tileset.extensionsUsed, refine: tileset.root.refine }));
  await visit(tileset.root, url, []);
}
let bytes = 0;
for (const [i, t] of list.entries()) {
  const data = Buffer.from(await (await get(t.url)).arrayBuffer());
  t.file = `${t.set}-${String(i).padStart(3, "0")}${/\.\w+$/.exec(new URL(t.url).pathname)[0]}`;
  writeFileSync(join(out, t.file), data);
  bytes += data.length;
}
writeFileSync(join(out, "tiles.json"), JSON.stringify(list, null, 1));
console.log(`${list.length} タイル（末端 ${list.filter((t) => t.leaf).length}） ${(bytes / 1e6).toFixed(1)} MB`);
