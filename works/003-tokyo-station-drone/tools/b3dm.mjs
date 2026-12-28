// b3dm（Draco 圧縮の glTF 入り）を開き、建物ごとに三角形をまとめて返す。
// 復号器 draco3d は作品の実行には要らないので、リポジトリには入れず DRACO_DIR で場所を渡す
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const require = createRequire(join(resolve(process.env.DRACO_DIR ?? "."), "package.json"));
const draco = await require("draco3d").createDecoderModule({});

export function readTile(file) {
  const b = readFileSync(file);
  if (b.toString("latin1", 0, 4) !== "b3dm") throw new Error(`b3dm ではない: ${file}`);
  const [fj, fb, bj, bb] = [12, 16, 20, 24].map((o) => b.readUInt32LE(o));
  const table = JSON.parse(b.toString("utf8", 28 + fj + fb, 28 + fj + fb + bj).trim() || "{}");
  const glb = b.subarray(28 + fj + fb + bj + bb);
  const length = glb.readUInt32LE(12);
  const gltf = JSON.parse(glb.toString("utf8", 20, 20 + length));
  const bin = glb.subarray(20 + length + 8);
  const centre = gltf.extensions?.CESIUM_RTC?.center ?? [0, 0, 0];
  const buildings = new Map();
  for (const mesh of gltf.meshes) {
    for (const p of mesh.primitives) {
      const ext = p.extensions.KHR_draco_mesh_compression;
      const view = gltf.bufferViews[ext.bufferView];
      const raw = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
      const decoder = new draco.Decoder();
      const buffer = new draco.DecoderBuffer();
      buffer.Init(new Int8Array(raw), raw.length);
      const m = new draco.Mesh();
      const status = decoder.DecodeBufferToMesh(buffer, m);
      if (!status.ok()) throw new Error(status.error_msg());
      const read = (id) => {
        const a = decoder.GetAttributeByUniqueId(m, id);
        const out = new draco.DracoFloat32Array();
        decoder.GetAttributeFloatForAllPoints(m, a, out);
        const list = Float32Array.from({ length: out.size() }, (_, i) => out.GetValue(i));
        draco.destroy(out);
        return list;
      };
      const position = read(ext.attributes.POSITION);
      const batch = read(ext.attributes._BATCHID);
      const face = new draco.DracoInt32Array();
      for (let i = 0; i < m.num_faces(); i++) {
        decoder.GetFaceFromMesh(m, i, face);
        const id = batch[face.GetValue(0)];
        if (!buildings.has(id)) buildings.set(id, []);
        const t = buildings.get(id);
        // glTF は Y が上。3D Tiles の座標（Z が上）へ戻してから、地球中心の座標にする
        for (let k = 0; k < 3; k++) {
          const v = face.GetValue(k) * 3;
          t.push([position[v] + centre[0], -position[v + 2] + centre[1], position[v + 1] + centre[2]]);
        }
      }
      for (const o of [face, m, buffer, decoder]) draco.destroy(o);
    }
  }
  return [...buildings].map(([id, points]) => ({ id: table.gml_id?.[id], attributes: Object.fromEntries(Object.entries(table).map(([k, v]) => [k, Array.isArray(v) ? v[id] : undefined])), points }));
}

// 地球中心の座標 → 東京駅を原点とする東・北・上（m）
const A = 6378137;
const E2 = 0.00669438002290079;
export function localFrame(lonDeg, latDeg, height) {
  const [lo, la] = [(lonDeg * Math.PI) / 180, (latDeg * Math.PI) / 180];
  const n = A / Math.sqrt(1 - E2 * Math.sin(la) ** 2);
  const o = [(n + height) * Math.cos(la) * Math.cos(lo), (n + height) * Math.cos(la) * Math.sin(lo), (n * (1 - E2) + height) * Math.sin(la)];
  return ([x, y, z]) => {
    const d = [x - o[0], y - o[1], z - o[2]];
    return [
      -Math.sin(lo) * d[0] + Math.cos(lo) * d[1],
      -Math.sin(la) * Math.cos(lo) * d[0] - Math.sin(la) * Math.sin(lo) * d[1] + Math.cos(la) * d[2],
      Math.cos(la) * Math.cos(lo) * d[0] + Math.cos(la) * Math.sin(lo) * d[1] + Math.sin(la) * d[2],
    ];
  };
}
