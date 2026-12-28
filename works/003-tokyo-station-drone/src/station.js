// 丸の内駅舎。柱間 1 つぶんの壁・窓・庇を組み、向きと位置を変えて並べる。
// 質感は station-shader.js、投光器と影は station-lights.js
import * as THREE from "../../../shared/lib/three/three.module.min.js";
import { mulberry32 } from "../../../shared/core/random.js";
import { CANOPIES, CHIMNEYS, STATION as S } from "./layout.js";
import { Builder, BUILDER_VERT } from "./kit.js";
import { LampSets } from "./station-lights.js";
import { STATION_FRAG } from "./station-shader.js";

const [BRICK, STRIPED, STONE, SLATE, METAL, GLASS, SASH, CLOCK, LAMP, PANE] = Array.from({ length: 10 }, (_, i) => i);
const WALL = 18.4;
const CURVE = 10;
const NONE = 99; // 柱間の繰り返しを持たない部品に渡す幅

const outline = (points) => new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
const extrude = (shape, depth) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: CURVE });
const at = (x, y, z, turn = 0) => new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z);

// 縦長の窓の輪郭。arch なら上を半円にする
function windowPath(target, w, sill, spring, arch, grow = 0, cx = 0) {
  const h = w / 2 + grow;
  target.moveTo(cx - h, sill - grow);
  target.lineTo(cx + h, sill - grow);
  if (arch) {
    target.lineTo(cx + h, spring);
    target.absarc(cx, spring, h, 0, Math.PI, false);
  } else {
    target.lineTo(cx + h, spring + grow);
    target.lineTo(cx - h, spring + grow);
  }
  target.lineTo(cx - h, sill - grow);
  return target;
}

// 壁の穴の奥に置く硝子と、木の窓枠。枠は本物の角材なので、下からの光で桟の影が硝子に出る
function sashes(b, w, { size, sill, spring, arch, seed, depth, x = 0 }, z = 0) {
  const top = arch ? spring + size / 2 : spring;
  const h = size / 2;
  const back = z - depth;
  b.shape(new THREE.ShapeGeometry(windowPath(new THREE.Shape(), size, sill, spring, arch, 0, x), CURVE), GLASS, w, back, (px, y) => [(px - x) / h, (y - sill) / (top - sill), seed]);
  const bar = (x0, x1, y0, y1, out) => b.box(x + x0, x + x1, y0, y1, back, back + out, SASH, w);
  bar(-h, -h + 0.11, sill, spring, 0.12);
  bar(h - 0.11, h, sill, spring, 0.12);
  bar(-h, h, sill, sill + 0.15, 0.13);
  if (!arch) bar(-h, h, spring - 0.12, spring, 0.12);
  bar(-0.055, 0.055, sill, top - 0.03, 0.10);
  const transom = sill + (spring - sill) * (arch ? 1 : 0.66);
  bar(-h, h, transom - 0.06, transom + 0.06, 0.14);
  if (size > 1.5) {
    for (const s of [-1, 1]) bar(s * h * 0.52 - 0.025, s * h * 0.52 + 0.025, sill, transom, 0.07);
    bar(-h, h, sill + (transom - sill) * 0.5 - 0.025, sill + (transom - sill) * 0.5 + 0.025, 0.07);
  }
}

// 1 階の弧の窓: 楔石を放射状に並べる
function voussoirs(b, w, r, y, x = 0) {
  const n = 9;
  for (let i = 0; i < n; i++) {
    const [a0, a1] = [((i + 0.06) / n) * Math.PI, ((i + 0.94) / n) * Math.PI];
    const key = i === (n - 1) / 2;
    const stone = i % 2 === 0;
    const R = r + (key ? 0.78 : stone ? 0.58 : 0.5);
    const q = [[r, a0], [R, a0], [R, a1], [r, a1]].map(([d, a]) => [x + Math.cos(a) * d, y + Math.sin(a) * d]);
    b.shape(extrude(outline(q), key ? 0.3 : stone ? 0.17 : 0.1), stone ? STONE : BRICK, w);
  }
}

// 2 階の窓飾り。三角と弓形を 1 つおきに変える
function pediment(b, w, half, y, round) {
  b.box(-half - 0.34, half + 0.34, y, y + 0.2, 0, 0.42, STONE, w);
  const rise = 0.62;
  const shape = round
    ? (() => { const s = new THREE.Shape(); const R = ((half + 0.3) ** 2 + rise ** 2) / (2 * rise); const a = Math.asin((half + 0.3) / R); s.absarc(0, y + 0.2 + rise - R, R, Math.PI / 2 - a, Math.PI / 2 + a, false); return s; })()
    : outline([[-half - 0.38, y + 0.2], [half + 0.38, y + 0.2], [0, y + 0.2 + rise + 0.08]]);
  b.shape(extrude(shape, 0.2), STONE, w);
  if (!round) for (const s of [-1, 1]) {
    const strip = outline([[s * (half + 0.46), y + 0.18], [0, y + 0.98], [0, y + 0.8], [s * (half + 0.2), y + 0.18]]);
    b.shape(extrude(strip, 0.44), STONE, w);
  }
  for (const s of [-1, 1]) b.box(s * (half + 0.17) - 0.1, s * (half + 0.17) + 0.1, y - 0.42, y, 0, 0.3, STONE, w);
}

// 柱間 1 つぶん。1 階は縞の煉瓦と弧の窓、2・3 階は煉瓦の壁に白い通し柱
function bay(w, { pilaster = true, striped = false, round = false } = {}) {
  const b = new Builder();
  const limit = w - (pilaster ? 1.7 : 1.05);
  const windows = [
    { size: Math.min(2.2, limit), sill: 1.55, spring: 4.85, arch: true, seed: 0.1, depth: 0.55 },
    { size: Math.min(1.8, limit), sill: 9.15, spring: 12.05, arch: false, seed: 0.2, depth: 0.46 },
    { size: Math.min(1.7, limit), sill: 14.35, spring: 16.55, arch: false, seed: 0.3, depth: 0.38 },
  ];
  const panel = (y0, y1, holes, mat) => {
    const wall = outline([[-w / 2, y0], [w / 2, y0], [w / 2, y1], [-w / 2, y1]]);
    for (const o of holes) wall.holes.push(windowPath(new THREE.Path(), o.size, o.sill, o.spring, o.arch));
    b.shape(extrude(wall, 0.6), mat, w, -0.6);
  };
  panel(0, 7.4, windows.slice(0, 1), STRIPED);
  panel(7.4, WALL, windows.slice(1), striped ? STRIPED : BRICK);
  for (const o of windows) sashes(b, w, o);

  const [ground, main, upper] = windows;
  voussoirs(b, w, ground.size / 2, ground.spring);
  b.box(-ground.size / 2 - 0.25, ground.size / 2 + 0.25, ground.sill - 0.24, ground.sill, -0.5, 0.26, STONE, w);
  // 2 階: 石の縁取り・張り出す窓台・持ち送り・破風
  for (const [o, cheek] of [[main, 0.24], [upper, 0.2]]) {
    const h = o.size / 2;
    for (const s of [-1, 1]) b.box(s > 0 ? h : -h - cheek, s > 0 ? h + cheek : -h, o.sill, o.spring, -0.3, 0.13, STONE, w);
    b.box(-h - cheek, h + cheek, o.spring, o.spring + 0.34, -0.3, 0.16, STONE, w);
    b.box(-h - 0.36, h + 0.36, o.sill - 0.2, o.sill, -0.4, 0.34, STONE, w);
  }
  for (const s of [-1, 1]) b.box(s * main.size * 0.4 - 0.09, s * main.size * 0.4 + 0.09, main.sill - 0.55, main.sill - 0.2, 0, 0.24, STONE, w);
  pediment(b, w, main.size / 2 + 0.05, main.spring + 0.34, round);
  b.box(-0.16, 0.16, upper.spring - 0.02, upper.spring + 0.52, 0, 0.26, STONE, w);
  b.box(-upper.size / 2 - 0.32, upper.size / 2 + 0.32, upper.spring + 0.34, upper.spring + 0.48, 0, 0.3, STONE, w);

  for (const s of [-1, 1]) {
    const span = (out) => (s < 0 ? [-w / 2, -w / 2 + out] : [w / 2 - out, w / 2]);
    b.box(...span(0.5), 1.2, 7.3, 0, 0.24, STRIPED, w);
    b.box(...span(0.6), 0, 1.2, 0, 0.36, STONE, w);
    if (pilaster) {
      // 台・柱・柱頭。柱は上へわずかに細い
      b.box(...span(0.56), 8.05, 9.0, 0, 0.5, STONE, w);
      b.box(...span(0.48), 9.0, 9.22, 0, 0.44, STONE, w);
      b.box(...span(0.4), 9.22, 16.7, 0, 0.32, STONE, w);
      b.box(...span(0.46), 16.7, 16.86, 0, 0.4, STONE, w);
      b.box(...span(0.42), 16.86, 17.35, 0, 0.36, STONE, w);
      b.box(...span(0.56), 17.35, 17.62, 0, 0.52, STONE, w);
    }
  }
  b.box(-w / 2, w / 2, 0, 0.8, 0, 0.24, STONE, w);
  b.box(-w / 2, w / 2, 7.3, 7.62, 0, 0.42, STONE, w);
  b.box(-w / 2, w / 2, 7.62, 8.05, 0, 0.72, STONE, w);
  b.box(-w / 2, w / 2, 13.62, 13.8, 0, 0.15, STONE, w);
  // 軒。段ごとに張り出し、下の壁へ深い影を落とす
  b.box(-w / 2, w / 2, 17.62, 18.05, 0, 0.3, STONE, w);
  b.box(-w / 2, w / 2, 18.4, 18.8, -0.6, 0.85, STONE, w);
  b.box(-w / 2, w / 2, 18.8, S.eave, -0.6, 1.1, STONE, w);
  const teeth = Math.round(w / 0.62);
  for (let i = 0; i < teeth; i++) {
    const x = -w / 2 + ((i + 0.5) * w) / teeth;
    b.box(x - 0.13, x + 0.13, 18.05, 18.4, 0, 0.72, STONE, w);
  }
  return b;
}

// 欄干。1 本ずつ、くびれた形の石を並べる
function balustrade(w) {
  const b = new Builder();
  const y = S.eave;
  const n = Math.round((w - 0.7) / 0.4);
  b.box(-w / 2, w / 2, y, y + 0.24, 0.5, 0.98, STONE, w);
  b.box(-w / 2, w / 2, y + 1.02, y + 1.24, 0.5, 0.98, STONE, w);
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + 0.7 + ((i + 0.5) * (w - 0.7)) / n;
    for (const [r, y0, y1] of [[0.07, 0.24, 0.38], [0.115, 0.38, 0.66], [0.06, 0.66, 1.02]]) b.box(x - r, x + r, y + y0, y + y1, 0.74 - r, 0.74 + r, STONE, w);
  }
  b.box(-w / 2, -w / 2 + 0.7, y, y + 1.4, 0.42, 1.06, STONE, w);
  b.box(-w / 2 - 0.06, -w / 2 + 0.76, y + 1.4, y + 1.54, 0.36, 1.12, STONE, w);
  return b;
}

// 腰折れ屋根の片側と、屋根窓
function mansard(w, depth, dormer, top = S.ridge) {
  const b = new Builder();
  const half = -depth / 2;
  const y0 = S.eave;
  b.quad([-w / 2, y0, 0.5], [w / 2, y0, 0.5], [w / 2, y0, -0.7], [-w / 2, y0, -0.7], METAL, w);
  b.quad([-w / 2, y0, -0.6], [w / 2, y0, -0.6], [w / 2, top - 0.8, -3.7], [-w / 2, top - 0.8, -3.7], SLATE, w);
  b.quad([-w / 2, top - 0.8, -3.7], [w / 2, top - 0.8, -3.7], [w / 2, top, half], [-w / 2, top, half], SLATE, w);
  b.box(-w / 2, w / 2, top - 0.95, top - 0.6, -3.95, -3.4, METAL, w);
  b.box(-w / 2, w / 2, top - 0.1, top + 0.4, half - 0.01, half + 0.25, METAL, w);
  if (dormer) {
    const y = 20.3;
    const o = { size: 1.15, sill: y + 0.35, spring: 21.9, arch: true, seed: 0.4, depth: 0.3 };
    b.shape(extrude(windowPath(new THREE.Shape(), 1.9, y, 21.9, true, 0.25), 2.6), METAL, w, -3.5);
    const front = windowPath(new THREE.Shape(), 1.6, y, 21.9, true, 0.1);
    front.holes.push(windowPath(new THREE.Path(), o.size, o.sill, o.spring, true));
    b.shape(extrude(front, 0.36), STONE, w, -0.9);
    sashes(b, w, o, -0.54);
    const hood = windowPath(new THREE.Shape(), 1.9, y + 1.5, 21.9, true, 0.32);
    hood.holes.push(windowPath(new THREE.Path(), 1.6, y + 1.5, 21.9, true, 0.1));
    b.shape(extrude(hood, 0.5), METAL, w, -0.9);
  }
  return b;
}

const circle = (r, y) => new THREE.Shape().absarc(0, y, r, 0, Math.PI * 2, false);

// 丸窓と白い縁
function roundWindow(b, w, r, y, dz, seed, mat = GLASS) {
  const ring = circle(r + 0.36, y);
  ring.holes.push(new THREE.Path().absarc(0, y, r, 0, Math.PI * 2, true));
  b.shape(extrude(ring, 0.34), STONE, w, dz);
  b.shape(new THREE.ShapeGeometry(circle(r, y), 14), mat, w, dz + 0.06, (x, yy) => [x / r, (yy - y) / r / 2 + 0.5, seed]);
}

// 輪郭 [[半径, 高さ], ...] を八角形に回した屋根の 1 面。原点は胴の壁の位置
function octagonRoof(profile, apothem, mat, w) {
  const b = new Builder();
  const tan = Math.tan(Math.PI / 8);
  const slope = profile.map((_, i) => {
    const p = profile[Math.max(0, i - 1)];
    const q = profile[Math.min(profile.length - 1, i + 1)];
    const n = [q[1] - p[1], p[0] - q[0]];
    const l = Math.hypot(...n) || 1;
    return [0, n[1] / l, n[0] / l];
  });
  let arc = 100; // 100 から始めて、斜面に沿った座標を持つ面だと質感の側へ伝える
  for (let i = 0; i < profile.length - 1; i++) {
    const [r0, y0] = profile[i];
    const [r1, y1] = profile[i + 1];
    const next = arc + Math.hypot(r1 - r0, y1 - y0);
    const [h0, h1] = [r0 * tan, r1 * tan];
    b.quad([-h0, y0, r0 - apothem], [h0, y0, r0 - apothem], [h1, y1, r1 - apothem], [-h1, y1, r1 - apothem], mat, w,
      [[-h0, arc, 0], [h0, arc, 0], [h1, next, 0], [-h1, next, 0]], [slope[i], slope[i], slope[i + 1], slope[i + 1]]);
    arc = next;
  }
  return b;
}

// 八角形の角に沿う縁。原点は中心
function octagonRib(profile, half, out, mat) {
  const b = new Builder();
  const cos = Math.cos(Math.PI / 8);
  for (let i = 0; i < profile.length - 1; i++) {
    const [z0, z1] = [profile[i][0] / cos, profile[i + 1][0] / cos];
    const [y0, y1] = [profile[i][1], profile[i + 1][1]];
    b.quad([-half, y0, z0 + out], [half, y0, z0 + out], [half, y1, z1 + out], [-half, y1, z1 + out], mat, NONE);
    b.quad([half, y0, z0 + out], [half, y0, z0 - 0.4], [half, y1, z1 - 0.4], [half, y1, z1 + out], mat, NONE);
    b.quad([-half, y0, z0 - 0.4], [-half, y0, z0 + out], [-half, y1, z1 + out], [-half, y1, z1 - 0.4], mat, NONE);
  }
  return b;
}

const DOME = [[12.1, 28.3], [11.95, 29.2], [11.6, 30.6], [10.95, 32.2], [10.0, 33.9], [8.7, 35.6], [7.1, 37.0], [5.4, 38.1], [3.9, 38.8], [3.1, 39.1]];
const CUPOLA = [[3.4, 43.3], [3.2, 44.0], [2.65, 45.0], [1.8, 46.0], [0.85, 46.8], [0.3, 48.0]];
const SKIRT = [[18.5, 19.3], [17.7, 20.0], [15.6, 23.0], [13.4, 25.0], [10.9, 25.6]];

// 屋根から顔を出す窓飾り。三角の破風と丸窓
function ornament(half, y, z, r) {
  const b = new Builder();
  const shoulder = y + half * 1.75;
  const peak = shoulder + half;
  b.shape(extrude(outline([[-half, y], [half, y], [half, shoulder], [0, peak], [-half, shoulder]]), 3.4), STONE, NONE, z - 3.4);
  roundWindow(b, NONE, r, y + half * 1.15, z, 0.6);
  for (const s of [-1, 1]) {
    const edge = s * (half + 0.45);
    const low = shoulder - 0.25;
    const roof = [[edge, low, z + 0.5], [0, peak + 0.3, z + 0.5], [0, peak + 0.3, z - 3.6], [edge, low, z - 3.6]];
    b.quad(...(s > 0 ? roof : roof.reverse()), METAL, NONE);
    b.shape(extrude(outline([[edge, low], [0, peak + 0.3], [0, peak - 0.15], [edge, low - 0.45]]), 0.4), STONE, NONE, z + 0.1);
  }
  return b;
}

// 先の尖った飾り。高さ y0〜y1
function spike(b, r, y0, y1, mat) {
  const n = 8;
  for (let i = 0; i < n; i++) {
    const [a, c] = [(i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2];
    b.quad([Math.sin(a) * r, y0, Math.cos(a) * r], [Math.sin(c) * r, y0, Math.cos(c) * r], [Math.sin(c) * r * 0.15, y1, Math.cos(c) * r * 0.15], [Math.sin(a) * r * 0.15, y1, Math.cos(a) * r * 0.15], mat, NONE);
  }
}

// 円い小ドーム
function bowl(r, y, h, mat) {
  const b = new Builder();
  const profile = Array.from({ length: 7 }, (_, i) => { const a = (i / 6) * Math.PI * 0.5; return [Math.max(0.05, r * Math.cos(a)), y + h * Math.sin(a)]; });
  for (let i = 0; i < 8; i++) b.stamp(octagonRoof(profile, 0, mat, NONE), at(0, 0, 0, (i * Math.PI) / 4));
  spike(b, 0.12, y + h - 0.05, y + h + 0.8, METAL);
  return b;
}

// 四角錐の屋根
function pyramid(b, [x0, x1, z0, z1], y0, y1, [rx, rz], mat = SLATE) {
  const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
  const [a, c, d, e] = [[x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]];
  const [A, C, D, E] = [[cx - rx, y1, cz + rz], [cx + rx, y1, cz + rz], [cx + rx, y1, cz - rz], [cx - rx, y1, cz - rz]];
  b.quad(a, c, C, A, mat, NONE);
  b.quad(c, d, D, C, mat, NONE);
  b.quad(d, e, E, D, mat, NONE);
  b.quad(e, a, A, E, mat, NONE);
}

// 角塔の上の白い石の階。持ち送り・3 つの小窓・張り出した軒
function attic(half, deep, y0, y1, n) {
  const b = new Builder();
  const front = (width) => {
    const f = new Builder();
    const wall = outline([[-width, y0], [width, y0], [width, y1], [-width, y1]]);
    const step = (width * 2 - 0.9) / n;
    const list = Array.from({ length: n }, (_, i) => ({ size: Math.min(0.95, step - 0.45), sill: y0 + 1.25, spring: y1 - 0.75, arch: false, seed: 0.5 + i * 0.031, depth: 0.35, x: -width + 0.45 + step * (i + 0.5) }));
    for (const o of list) wall.holes.push(windowPath(new THREE.Path(), o.size, o.sill, o.spring, false, 0, o.x));
    f.shape(extrude(wall, 0.5), STONE, NONE, -0.5);
    for (const o of list) {
      sashes(f, NONE, o);
      f.box(o.x - o.size / 2 - 0.15, o.x + o.size / 2 + 0.15, o.sill - 0.18, o.sill, -0.3, 0.2, STONE, NONE);
    }
    for (let i = 0; i <= n; i++) {
      const x = -width + 0.45 + step * i;
      f.box(x - 0.17, x + 0.17, y0 + 0.9, y1 - 0.4, 0, 0.16, STONE, NONE);
      f.box(x - 0.2, x + 0.2, y0, y0 + 0.75, 0, 0.3, STONE, NONE);
    }
    f.box(-width - 0.1, width + 0.1, y0 + 0.75, y0 + 0.95, -0.3, 0.34, STONE, NONE);
    f.box(-width - 0.3, width + 0.3, y1 - 0.4, y1 - 0.12, -0.4, 0.42, STONE, NONE);
    f.box(-width - 0.6, width + 0.6, y1 - 0.12, y1 + 0.22, -0.4, 0.75, STONE, NONE);
    return f;
  };
  for (const [turn, width, out] of [[0, half, deep], [Math.PI, half, deep], [Math.PI / 2, deep, half], [-Math.PI / 2, deep, half]]) {
    const m = new THREE.Matrix4().makeRotationY(turn).multiply(at(0, 0, out));
    b.stamp(front(width), m, turn * 0.07);
  }
  return b;
}

// 八角の小塔。radius は中心から面まで
function turret(radius, top, cap) {
  const b = new Builder();
  const w = 2 * radius * Math.tan(Math.PI / 8);
  const face = new Builder();
  face.quad([-w / 2, 0, 0], [w / 2, 0, 0], [w / 2, top, 0], [-w / 2, top, 0], STRIPED, NONE);
  for (const [y, h, out] of [[0, 1.4, 0.2], [7.3, 0.7, 0.26], [13.1, 0.4, 0.16], [18.4, 0.8, 0.45], [top - 0.5, 0.6, 0.45]]) face.box(-w / 2 - 0.1, w / 2 + 0.1, y, y + h, -0.2, out, STONE, NONE);
  const y = top - 3.6;
  face.shape(new THREE.ShapeGeometry(windowPath(new THREE.Shape(), w * 0.5, y, y + 1.8, true), CURVE), GLASS, NONE, 0.03, (x, yy) => [x / (w * 0.25), (yy - y) / 2.2, 0.7]);
  const k = radius + 0.45;
  const profile = [[k, top + 0.1], [k * 0.97, top + cap * 0.18], [k * 0.86, top + cap * 0.4], [k * 0.62, top + cap * 0.64], [k * 0.3, top + cap * 0.84], [0.08, top + cap]];
  face.stamp(octagonRoof(profile, radius, METAL, NONE), new THREE.Matrix4());
  for (let i = 0; i < 8; i++) b.stamp(face, at(0, 0, 0, (i * Math.PI) / 4).multiply(at(0, 0, radius)), i * 0.03);
  spike(b, 0.16, top + cap - 0.2, top + cap + 2.4, METAL);
  return { b, face };
}

// ドームの玄関の上の破風
function gable(w, y0, peak, out, r, deep) {
  const b = new Builder();
  b.shape(extrude(outline([[-w / 2, y0], [w / 2, y0], [w / 2, y0 + 1.6], [0, peak], [-w / 2, y0 + 1.6]]), 0.7), BRICK, NONE, out - 0.7);
  const rise = peak - y0 - 1.6;
  for (const s of [-1, 1]) {
    const e = (s * w) / 2;
    b.shape(extrude(outline([[0, peak + 0.65], [0, peak - 0.2], [e, y0 + 1.1], [e + s * 0.55, y0 + 1.85]]), 1.05), STONE, NONE, out - 0.55);
    b.quad(...(s > 0 ? [[e + 0.5, y0 + 1.6, out], [e + 0.5, y0 + 1.6, out - deep], [0, peak + 0.5, out - deep], [0, peak + 0.5, out]] : [[0, peak + 0.5, out], [0, peak + 0.5, out - deep], [e - 0.5, y0 + 1.6, out - deep], [e - 0.5, y0 + 1.6, out]]), SLATE, NONE);
    b.box(e - 0.5, e + 0.5, y0, y0 + 3.2, out - 0.6, out + 0.4, STONE, NONE);
    b.stamp(bowl(0.55, y0 + 3.2, 0.7, METAL), at(e, 0, out - 0.1));
    b.box(s * w * 0.24 - 0.22, s * w * 0.24 + 0.22, y0 + 0.5, y0 + 3.6, out, out + 0.2, STONE, NONE);
  }
  b.box(-w / 2, w / 2, y0, y0 + 0.5, out - 0.3, out + 0.45, STONE, NONE);
  roundWindow(b, NONE, r, y0 + rise * 0.42 + 0.9, out + 0.02, 0.8);
  spike(b, 0.2, peak + 0.5, peak + 3, METAL);
  return b;
}

// 中央の大きな丸い破風。奥まった壁を弧の庇が囲み、下に隠した灯りで内側だけが光る。座標は街のまま
function centre() {
  const b = new Builder();
  const Z = 3.8;
  const face = new THREE.Shape();
  face.moveTo(-5.7, 0);
  face.lineTo(5.7, 0);
  face.lineTo(5.7, 22.6);
  face.lineTo(4.0, 22.6);
  face.absarc(0, 22.6, 4.0, 0, Math.PI, false);
  face.lineTo(-5.7, 22.6);
  face.lineTo(-5.7, 0);
  const niche = windowPath(new THREE.Path(), 5.6, 8.2, 22.4, true);
  face.holes.push(niche);
  b.shape(extrude(face, 1.7), BRICK, NONE, Z - 1.7);
  // 奥の壁と、2 階・3 階の窓
  const back = windowPath(new THREE.Shape(), 5.6, 8.2, 22.4, true);
  const windows = [
    { size: 2.1, sill: 9.5, spring: 11.3, arch: true, seed: 0.2, depth: 0.4 },
    { size: 1.7, sill: 14.5, spring: 17.1, arch: false, seed: 0.3, depth: 0.4 },
  ];
  for (const o of windows) back.holes.push(windowPath(new THREE.Path(), o.size, o.sill, o.spring, o.arch));
  b.shape(extrude(back, 0.5), BRICK, NONE, Z - 1.25);
  for (const o of windows) sashes(b, NONE, o, Z - 0.75);
  const local = new Builder();
  voussoirs(local, NONE, 1.05, 11.3);
  pediment(local, NONE, 1.05, 17.5, false);
  for (const s of [-1, 1]) {
    local.box(s * 1.08 - 0.2, s * 1.08 + 0.2, 14.3, 17.5, 0, 0.26, STONE, NONE);
    // 内側の、1 段おきに幅の変わる隅石
    for (let i = 0; i < 17; i++) { const wide = i % 2 ? 0.36 : 0.6; local.box(s > 0 ? 2.8 - wide : -2.8, s > 0 ? 2.8 : -2.8 + wide, 8.6 + i * 0.72, 9.1 + i * 0.72, 0, 0.14, STONE, NONE); }
  }
  local.box(-1.5, 1.5, 14.05, 14.3, -0.2, 0.62, STONE, NONE);
  for (const s of [-1, 1]) local.box(s * 1.0 - 0.14, s * 1.0 + 0.14, 13.4, 14.05, 0, 0.42, STONE, NONE);
  // 弓形の白い帯。ここから上に大時計
  const band = new THREE.Shape();
  band.absarc(0, 15.9, 5.05, Math.PI * 0.315, Math.PI * 0.685, false);
  band.absarc(0, 15.9, 4.55, Math.PI * 0.685, Math.PI * 0.315, true);
  local.shape(extrude(band, 0.6), STONE, NONE);
  roundWindow(local, NONE, 0.98, 23.0, 0.05, 0.8, CLOCK);
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * Math.PI * 2;
    if (Math.sin(a) < -0.75) continue;
    const half = i % 2 ? 0.1 : 0.13;
    const q = [[1.5, a - half], [2.35, a - half * 0.8], [2.35, a + half * 0.8], [1.5, a + half]].map(([r, t]) => [Math.cos(t) * r, 23.0 + Math.sin(t) * r]);
    local.shape(extrude(outline(q), 0.14), STONE, NONE);
  }
  b.stamp(local, at(0, 0, Z - 0.75));
  // local の頂点は奥の壁を原点にした値を持つので、灯りの計算に合わせて街の座標へそろえる
  world(b);

  const ring = (r0, r1, z0, depth, mat) => {
    const s = new THREE.Shape();
    s.absarc(0, 22.5, r1, 0, Math.PI, false);
    s.absarc(0, 22.5, r0, Math.PI, 0, true);
    b.shape(extrude(s, depth), mat, NONE, z0);
  };
  ring(2.8, 3.35, Z, 0.28, STONE);
  ring(3.35, 3.9, Z, 0.5, STONE);
  ring(3.9, 4.5, Z - 1.9, 2.75, STONE);
  ring(4.5, 4.62, Z - 2.0, 3.0, METAL);
  for (const s of [-1, 1]) {
    const x = s * 4.55;
    b.box(x - 0.72, x + 0.72, 12.9, 21.1, Z, Z + 0.3, STONE, NONE);
    b.shape(extrude(outline([[x - 0.72, 12.9], [x - 0.3, 12.2], [x + 0.3, 12.2], [x + 0.72, 12.9]]), 0.3), STONE, NONE, Z);
    b.box(x - 0.84, x + 0.84, 21.1, 21.4, Z, Z + 0.46, STONE, NONE);
    b.box(x - 0.5, x + 0.5, 20.0, 20.9, Z + 0.3, Z + 0.5, METAL, NONE); // 柱頭の花綱
    for (const [y0, y1, out] of [[21.4, 21.85, 0.4], [21.85, 22.2, 0.75], [22.2, 22.62, 1.05]]) b.box(s > 0 ? 3.9 : -6.1 - out * 0.2, s > 0 ? 6.1 + out * 0.2 : -3.9, y0, y1, Z - 1.7, Z + out, STONE, NONE);
    for (let i = 0; i < 4; i++) b.box(x - 0.95 + i * 0.6, x - 0.7 + i * 0.6, 21.62, 21.85, Z + 0.4, Z + 0.68, STONE, NONE);
  }
  spike(b, 0.5, 27.1, 29.2, METAL);
  return b;
}

// 組み立て器の全頂点について、部品の座標を置いた後の座標に書き換える
function world(b) {
  for (let i = 0; i < b.length; i += 18) b.data.copyWithin(i + 6, i, i + 6);
}

// 車寄せ。縞の袖壁・白い円柱・奥の明るい扉・小さな丸屋根 2 つ
function porch() {
  const b = new Builder();
  const [Z0, Z1] = [3.8, 9.2];
  for (const s of [-1, 1]) {
    const [a, c] = s > 0 ? [3.3, 6.5] : [-6.5, -3.3];
    b.box(a, c, 0.6, 7.0, Z0, Z1, STRIPED, NONE);
    b.box(a - 0.14, c + 0.14, 0, 1.3, Z0, Z1 + 0.16, STONE, NONE);
    for (const y of [2.3, 3.5, 4.7, 5.9]) b.box(a - 0.05, c + 0.05, y, y + 0.42, Z0, Z1 + 0.06, STONE, NONE);
    b.stamp(bowl(1.35, 10.0, 1.35, STONE), at(s * 4.9, 0, Z1 - 1.6));
    b.box(s * 4.9 - 1.5, s * 4.9 + 1.5, 9.3, 10.0, Z1 - 3.1, Z1 - 0.1, STONE, NONE);
    for (const [r, y0, y1] of [[0.44, 0.6, 1.4], [0.33, 1.4, 6.0], [0.46, 6.0, 6.45]]) for (let i = 0; i < 8; i++) b.stamp(octagonRoof([[r, y0], [r * 0.93, y1]], 0, STONE, NONE), at(s * 2.55, 0, Z1 - 0.55, (i * Math.PI) / 4));
  }
  const back = outline([[-3.3, 0.6], [3.3, 0.6], [3.3, 7.0], [-3.3, 7.0]]);
  back.holes.push(windowPath(new THREE.Path(), 3.3, 0.7, 5.4, false));
  b.shape(extrude(back, 0.4), STONE, NONE, Z1 - 2.6);
  // 扉。光る硝子の前に、扇形に開く鉄の飾り格子
  b.shape(new THREE.ShapeGeometry(windowPath(new THREE.Shape(), 3.3, 0.7, 5.4, false)), LAMP, NONE, Z1 - 2.55, (x, y) => [x / 1.65, (y - 0.7) / 4.7, 0.9]);
  for (let i = 0; i < 9; i++) {
    const a = Math.PI * (0.1 + (0.8 * i) / 8);
    const [dx, dy] = [Math.cos(a), Math.sin(a)];
    const [px, py] = [-dy * 0.03, dx * 0.03];
    b.quad([px, 2.4 + py, Z1 - 2.3], [-px, 2.4 - py, Z1 - 2.3], [dx * 1.5 - px, 2.4 + dy * 2 - py, Z1 - 2.3], [dx * 1.5 + px, 2.4 + dy * 2 + py, Z1 - 2.3], METAL, NONE);
  }
  for (const x of [-1.62, -0.03, 1.56]) b.box(x, x + 0.06, 0.7, 5.4, Z1 - 2.34, Z1 - 2.28, METAL, NONE);
  for (const y of [2.3, 4.5]) b.box(-1.65, 1.65, y, y + 0.07, Z1 - 2.34, Z1 - 2.28, METAL, NONE);
  for (const [y0, y1, out] of [[7.0, 7.7, 0.1], [7.7, 8.1, 0.35], [8.1, 8.45, 0.65], [8.45, 9.3, 0.15]]) b.box(-6.6 - out, 6.6 + out, y0, y1, Z0, Z1 + out, STONE, NONE);
  for (let i = 0; i < 26; i++) b.box(-6.4 + i * 0.5, -6.18 + i * 0.5, 7.86, 8.1, Z1 + 0.3, Z1 + 0.55, STONE, NONE);
  b.shape(extrude(outline([[-2.6, 9.3], [2.6, 9.3], [0, 10.7]]), 0.5), STONE, NONE, Z1 - 0.5);
  b.box(-7.2, 7.2, 0, 0.3, Z0, 10.6, STONE, NONE);
  b.box(-7.0, 7.0, 0.3, 0.6, Z0, 10.1, STONE, NONE);
  return b;
}

// ガラスの庇。下面の灯りで、足元だけが白く明るい
function canopy({ x, z0, z1, half, h }) {
  const b = new Builder();
  const y = h / S.rise;
  b.box(x - half, x + half, y, y + 0.05, z0, z1, PANE, NONE);
  for (const z of [z0 + 0.1, z1 - 0.12]) b.box(x - half, x + half, y - 0.2, y, z - 0.06, z + 0.06, METAL, NONE);
  for (let i = 0; i <= 6; i++) { const q = x - half + (i * half) / 3; b.box(q - 0.04, q + 0.04, y - 0.14, y, z0, z1, METAL, NONE); }
  for (const s of [-1, 1]) for (const z of [z1 - 0.7]) b.box(x + s * (half - 0.8) - 0.07, x + s * (half - 0.8) + 0.07, 0, y, z - 0.07, z + 0.07, METAL, NONE);
  for (let i = 0; i < 3; i++) b.box(x - half + 0.6 + (i * (half * 2 - 1.2)) / 3, x - half + 0.3 + ((i + 1) * (half * 2 - 1.2)) / 3, y - 0.1, y - 0.06, z0 + 1.6, z0 + 1.72, LAMP, NONE);
  return b;
}

function chimney() {
  const b = new Builder();
  b.box(-0.75, 0.75, 21, 26.3, -0.55, 0.55, STRIPED, NONE);
  b.box(-0.95, 0.95, 26.3, 26.6, -0.75, 0.75, STONE, NONE);
  for (const s of [-1, 1]) b.box(s * 0.36 - 0.22, s * 0.36 + 0.22, 26.6, 27.5, -0.22, 0.22, METAL, NONE);
  return b;
}

function assemble(sets) {
  const b = new Builder();
  const random = mulberry32(1914);
  const m = new THREE.Matrix4();
  const D = S.depth;
  const here = new THREE.Matrix4();
  const place = (module, x, z, turn = 0, base = here, seed = random() * 7) => b.stamp(module, m.makeRotationY(turn).setPosition(x, 0, z).premultiply(base), seed);

  // 同じ寸法の柱間は 1 度だけ組み、影もその 1 つで焼く
  const cache = new Map();
  const cached = (key, make) => {
    if (!cache.has(key)) cache.set(key, make());
    return cache.get(key);
  };
  const row = (part, w) => {
    const all = new Builder();
    for (const i of [-1, 0, 1]) all.stamp(part, at(i * w, 0, 0));
    return all;
  };
  const bays = (w, options) => cached(`bay ${w.toFixed(3)} ${JSON.stringify(options)}`, () => {
    const part = bay(w, options);
    const h = w / 2;
    const lamps = [-h, h].flatMap((x) => [
      // 足元の強い灯り、通し柱の付け根の細い光、軒の際をなめる光
      { at: [x, 0.25, 1.75], to: [x, 5.9, 0], power: 13, half: 50, core: 0.15 },
      options.pilaster === false
        ? { at: [x, 8.15, 0.95], to: [x, 14, -0.05], power: 5, half: 24, core: 0.2 }
        : { at: [x, 8.12, 1.02], to: [x, 15.2, 0.05], power: 24, half: 20, core: 0.3, tint: 0.4 },
    ]);
    lamps.push({ at: [0, 8.12, 0.98], to: [0, 13.2, 0.05], power: 5, half: 42, core: 0.1 });
    return part.lit(sets.add(lamps, row(part, w)));
  });
  const rail = (w) => cached(`rail ${w.toFixed(3)}`, () => {
    const part = balustrade(w);
    return part.lit(sets.add([-0.25, 0.25].map((x) => ({ at: [x * w, S.eave + 0.03, 1.45], to: [x * w, S.eave + 0.9, 0.7], power: 0.9, half: 62, core: 0.1, tint: 0.4 })), row(part, w)));
  });
  const roof = (w, depth, dormer, top) => cached(`roof ${w.toFixed(3)} ${depth} ${dormer} ${top}`, () => {
    const part = mansard(w, depth, dormer, top);
    return part.lit(sets.add([{ at: [0, S.eave + 0.05, 0.3], to: [0, 22.4, -1.1], power: 1.5, half: 55, core: 0.1 }], part));
  });
  const run = (x0, x1, n, z, back, { base, depth = D, dormer = true, top, ...options } = {}) => {
    const w = (x1 - x0) / n;
    for (let i = 0; i < n; i++) {
      const x = x0 + (i + 0.5) * w;
      const turn = back ? Math.PI : 0;
      place(bays(w, { ...options, round: i % 2 === 1 }), x, z, turn, base);
      place(rail(w), x, z, turn, base);
      place(roof(w, depth, dormer && i % 2 === 0, top), x, z, turn, base);
    }
  };
  const endWall = (x, turn, base) => {
    const w = D / 5;
    for (let i = 0; i < 5; i++) for (const p of [bays(w, {}), rail(w), roof(w, 17, false)]) place(p, x, -D + (i + 0.5) * w, turn, base);
  };
  const towers = (radius, top, cap) => cached(`turret ${radius} ${top}`, () => {
    const { b: part, face } = turret(radius, top, cap);
    return part.lit(sets.add([
      { at: [0, 0.3, 1.5], to: [0, 6, 0], power: 9, half: 42, core: 0.1 },
      { at: [0, 8.1, 0.75], to: [0, 14, 0], power: 5, half: 24, core: 0.1 },
      { at: [0, 19.3, 1.0], to: [0, 23, 0], power: 3.2, half: 40, core: 0.1 },
    ], face));
  });

  const corner = towers(2.3, 21.5, 5.2);
  for (const back of [false, true]) {
    const z = back ? -D : 0;
    for (const s of [-1, 1]) {
      const pair = (x0, x1) => (s > 0 ? [x0, x1] : [-x1, -x0]);
      run(...pair(18.8, 42), 5, z, back);
      run(...pair(42, 52), 2, back ? z - 0.6 : 1.8, back, { striped: true, pilaster: false, dormer: false });
      run(...pair(52, 84), 7, z, back);
      run(...pair(114, S.end), 5, z, back);
    }
  }
  run(-18.8, 18.8, 8, -D - 0.8, true, { dormer: false });
  for (const s of [-1, 1]) run(...(s > 0 ? [5.7, 14.4] : [-14.4, -5.7]), 3, 2.5, false, { pilaster: false, dormer: false });
  // 南の端は 45 度折れて、線路の側へ続く
  const bend = new THREE.Matrix4().makeRotationY(Math.PI / 4).setPosition(S.end - 0.5, 0, 0);
  for (const back of [false, true]) run(0, S.bend, 6, back ? -D : 0, back, { base: bend });
  endWall(S.bend, Math.PI / 2, bend);
  place(corner, S.bend, -1, 0, bend);
  place(corner, S.end - 0.5, -0.6);
  endWall(-S.end, -Math.PI / 2);
  for (const z of [-0.6, -D + 0.6]) place(corner, -S.end, z);

  // 中央の角塔と、途中の棟の上の白い階
  const crown = (key, half, deep, y0, y1, n, roofTop, ridge) => cached(key, () => {
    const part = attic(half, deep, y0, y1, n);
    // 4 面とも面を原点にした座標を持つので、正面の 2 灯だけで足りる
    const flat = new Builder();
    flat.box(-half, half, y0, y1, -1, 0, STONE, NONE);
    part.lit(sets.add([-0.6, 0.6].map((x) => ({ at: [x * half, y0 + 0.05, 0.85], to: [x * half, y0 + 4, 0], power: 3.4, half: 46, core: 0.1, tint: 0.35 })), flat));
    const cap = new Builder();
    pyramid(cap, [-half - 0.6, half + 0.6, -deep - 0.6, deep + 0.6], y1 + 0.22, roofTop, ridge);
    for (const x of ridge[0] ? [-ridge[0], ridge[0]] : [0]) { const f = new Builder(); spike(f, 0.22, roofTop - 0.2, roofTop + 2.2, METAL); cap.stamp(f, at(x, 0, 0)); }
    part.stamp(cap, new THREE.Matrix4());
    return part;
  });
  for (const s of [-1, 1]) {
    const x = s * 16.6;
    // 塔の正面は柱間 1 つぶん。側面は縞の壁
    place(bays(4.4, { striped: true, pilaster: false, tower: true }), x, 4.0);
    place(crown("tower", 2.2, 2.2, S.eave, 24.6, 3, 28.6, [0, 0]), x, 1.8);
    const side = cached("side", () => {
      const part = new Builder();
      part.quad([-2.3, 0, 0], [2.3, 0, 0], [2.3, S.eave, 0], [-2.3, S.eave, 0], STRIPED, NONE);
      for (const [y0, y1, out] of [[0, 1.2, 0.24], [7.3, 8.05, 0.4], [18.0, S.eave, 0.6]]) part.box(-2.3, 2.3, y0, y1, 0, out, STONE, NONE);
      return part.lit(sets.add([{ at: [0, 0.3, 1.5], to: [0, 6, 0], power: 4, half: 45, core: 0.1 }, { at: [0, 8.1, 0.8], to: [0, 14, 0], power: 2.5, half: 26, core: 0.1 }], part));
    });
    for (const e of [-1, 1]) place(side, x + e * 2.2, 1.7, (e * Math.PI) / 2);
    for (const [q, z1] of [[s * 42, 1.8], [s * 52, 1.8]]) b.box(q - 0.3, q + 0.3, 0, S.eave, -1, z1, STRIPED, NONE);
    place(crown("mid", 4.9, 2.6, S.eave, 23.4, 5, 29.2, [1.6, 0]), s * 47, -0.8);
  }

  // 中央。屋根・大きな丸い破風・車寄せをまとめて、焦点を絞った灯りで見せる
  const middle = centre();
  const entry = porch();
  world(entry);
  const both = new Builder();
  both.stamp(middle, here);
  both.stamp(entry, here);
  const pair = (lamp) => [-1, 1].map((s) => ({ ...lamp, at: [lamp.at[0] * s, ...lamp.at.slice(1)], to: [lamp.to[0] * s, ...lamp.to.slice(1)] }));
  middle.lit(sets.add([
    ...pair({ at: [4.5, 10.05, 5.75], to: [4.55, 18.2, 3.95], power: 62, half: 21, core: 0.3, tint: 0.5 }),
    ...pair({ at: [2.0, 9.4, 5.4], to: [1.2, 15.5, 3.0], power: 32, half: 28, core: 0.1, tint: 0.1 }),
    ...pair({ at: [1.5, 20.95, 3.55], to: [0.9, 24.6, 3.0], power: 13, half: 62, core: 0.1, tint: 0.35 }),
    ...pair({ at: [3.2, 20.9, 5.6], to: [2.6, 25.2, 4.2], power: 16, half: 38, core: 0.2, tint: 0.3 }),
    ...pair({ at: [5.4, 9.4, 4.8], to: [5.4, 15, 3.8], power: 5, half: 22, core: 0.1 }),
  ], both));
  entry.lit(sets.add([
    ...pair({ at: [4.9, 0.7, 10.4], to: [4.9, 6, 9.0], power: 12, half: 44, core: 0.1, tint: 0.2 }),
    { at: [0, 6.8, 8.6], to: [0, 2, 7.4], power: 9, half: 66, core: 0.2, tint: 0.7 },
    ...pair({ at: [2.55, 0.75, 9.9], to: [2.5, 6, 8.7], power: 8, half: 28, core: 0.1, tint: 0.4 }),
    ...pair({ at: [3.2, 8.7, 10.4], to: [4.4, 10.8, 7.8], power: 4, half: 42, core: 0.1, tint: 0.3 }),
    ...pair({ at: [7.8, 0.3, 10.2], to: [6.4, 5, 7.0], power: 9, half: 40, core: 0.1 }),
  ], both));
  b.stamp(middle, here);
  b.stamp(entry, here);
  const big = new Builder();
  pyramid(big, [-19.2, 19.2, -D - 0.6, 1.9], S.eave, 31.2, [6.0, 0.6]);
  big.box(-6.4, 6.4, 31.0, 31.5, -10.5, -8.2, METAL, NONE);
  for (let i = 0; i < 14; i++) big.box(-6.1 + i * 0.93, -5.95 + i * 0.93, 31.5, 32.2, -8.45, -8.3, METAL, NONE);
  big.box(-6.3, 6.3, 32.2, 32.32, -8.5, -8.25, METAL, NONE);
  for (const s of [-1, 1]) {
    const f = new Builder();
    spike(f, 0.28, 31.4, 35.0, METAL);
    big.stamp(f, at(s * 6.2, 0, -9.3));
    big.box(s * 7.6 - 0.7, s * 7.6 + 0.7, 20.4, 23.2, -2.6, 0.9, STONE, NONE);
    big.box(s * 7.6 - 0.95, s * 7.6 + 0.95, 23.2, 23.5, -2.8, 1.15, METAL, NONE);
    const o = { size: 0.8, sill: 21.2, spring: 22.7, arch: false, seed: 0.55, depth: 0, x: s * 7.6 };
    sashes(big, NONE, o, 0.93);
  }
  b.stamp(big, here);

  for (const [x, z] of CHIMNEYS) place(cached("chimney", () => chimney().lit(sets.add([{ at: [0, 20.6, 1.6], to: [0, 25, 0], power: 1.8, half: 40, core: 0.1 }], chimney()))), x, z);
  for (const c of CANOPIES) {
    const part = canopy(c);
    const lamps = [-0.5, 0.5].map((q) => ({ at: [c.x + q * c.half, c.h / S.rise - 0.15, c.z0 + 1.6], to: [c.x + q * c.half, 0, c.z0 + 1.7], power: 5, half: 68, core: 0.1, tint: 0.8 }));
    b.stamp(part.lit(sets.add(lamps, part)), here, random() * 7);
  }

  dome(b, { sets, run, place, bays, rail, towers, random, m });
  return b;
}

function dome(b, { sets, run, place, bays, rail, towers, random, m }) {
  const T = Math.tan(Math.PI / 8);
  const wide = 2 * S.pavilion * T;
  const w = (wide - 1) / 3;
  // 八角形の棟の 1 面
  const pavilion = new Builder();
  for (const i of [-1, 0, 1]) {
    pavilion.stamp(bays(w, { round: i === 0 }), at(i * w, 0, 0), i * 0.013);
    pavilion.stamp(rail(w), at(i * w, 0, 0));
  }
  const quoin = new Builder();
  for (const s of [-1, 1]) {
    const x = s * (wide / 2 - 0.2);
    quoin.box(x - 0.5, x + 0.5, 1.2, 17.6, -0.6, 0.55, STRIPED, NONE);
    quoin.box(x - 0.6, x + 0.6, 0, 1.3, -0.6, 0.8, STONE, NONE);
    quoin.box(x - 0.6, x + 0.6, 17.2, S.eave + 1.3, -0.6, 1.05, STONE, NONE);
  }
  quoin.lit(sets.add([-1, 1].flatMap((s) => [
    { at: [s * wide * 0.47, 0.3, 2.2], to: [s * wide * 0.485, 6, 0.4], power: 10, half: 36, core: 0.1 },
    { at: [s * wide * 0.47, 8.1, 1.3], to: [s * wide * 0.485, 15, 0.5], power: 9, half: 20, core: 0.1 },
  ]), quoin));
  pavilion.stamp(quoin, new THREE.Matrix4());
  const skirt = octagonRoof(SKIRT, S.pavilion, SLATE, w);
  skirt.stamp(ornament(1.35, 19.9, -0.7, 0.75), new THREE.Matrix4());
  skirt.lit(sets.add([-4, 4].map((x) => ({ at: [x, 19.5, 1.0], to: [x * 0.5, 23.2, -1.6], power: 2.6, half: 50, core: 0.1 })), skirt));
  pavilion.stamp(skirt, new THREE.Matrix4());

  // ドーム本体の 1 面。胴の窓は暖かく灯り、屋根は暗いスレートの斜面を下からなめる
  const side = 2 * S.apothem * T;
  const face = new Builder();
  face.box(-side / 2, side / 2, 24.8, 27.7, -0.6, -0.1, BRICK, NONE);
  for (const x of [-0.375, -0.125, 0.125, 0.375].map((q) => q * side)) {
    const o = { size: 1.05, sill: 25.5, spring: 26.7, arch: false, seed: 0.5 + x * 0.013, depth: 0.0, x };
    sashes(face, NONE, o, -0.08);
    face.box(x - 0.72, x + 0.72, 25.28, 25.48, -0.2, 0.18, STONE, NONE);
    face.box(x - 0.72, x + 0.72, 26.74, 26.95, -0.2, 0.16, STONE, NONE);
    for (const s of [-1, 1]) face.box(x + s * 0.62 - 0.1, x + s * 0.62 + 0.1, 25.48, 26.74, -0.2, 0.06, STONE, NONE);
  }
  for (const x of [-side / 2, -side / 4, 0, side / 4, side / 2]) face.box(x - 0.2, x + 0.2, 24.8, 27.5, -0.2, 0.2, STONE, NONE);
  face.box(-side / 2 - 0.25, side / 2 + 0.25, 27.5, 27.95, -0.6, 0.7, STONE, NONE);
  face.box(-side / 2 - 0.4, side / 2 + 0.4, 27.95, 28.35, -0.8, 1.1, STONE, NONE);
  face.stamp(octagonRoof(DOME, S.apothem, SLATE, NONE), new THREE.Matrix4());
  face.stamp(ornament(1.35, 28.4, 1.15, 0.72), new THREE.Matrix4());
  const eyes = [-1, 1].flatMap((s) => [
    { at: [s * 2.3, 24.9, 1.3], to: [s * 2.3, 27.4, -0.1], power: 5, half: 62, core: 0.1, tint: 0.2 },
    { at: [s * 3.1, 28.45, 2.7], to: [s * 1.9, 33.6, 0.0], power: 52, half: 34, core: 0.05, tint: 0.25 },
  ]);
  eyes.push({ at: [0, 28.5, 3.4], to: [0, 31.2, 1.3], power: 3, half: 34, core: 0.1, tint: 0.2 });
  face.lit(sets.add(eyes, face));

  const A = 2.6;
  const lw = 2 * A * T;
  const lantern = new Builder();
  lantern.box(-lw / 2 - 0.15, lw / 2 + 0.15, 38.8, 39.4, -0.5, 0.5, STONE, NONE);
  const wall = outline([[-lw / 2, 39.4], [lw / 2, 39.4], [lw / 2, 42.9], [-lw / 2, 42.9]]);
  wall.holes.push(windowPath(new THREE.Path(), 1.25, 39.8, 41.6, true));
  lantern.shape(extrude(wall, 0.3), METAL, NONE, -0.3);
  sashes(lantern, NONE, { size: 1.25, sill: 39.8, spring: 41.6, arch: true, seed: 0.95, depth: 0.28 });
  lantern.box(-lw / 2 - 0.25, lw / 2 + 0.25, 42.9, 43.35, -0.5, 0.75, METAL, NONE);
  lantern.stamp(octagonRoof(CUPOLA, A, SLATE, NONE), new THREE.Matrix4());
  lantern.lit(sets.add([{ at: [0, 39.5, 1.5], to: [0, 42.6, 0], power: 3.4, half: 44, core: 0.1 }], lantern));

  const rib = octagonRib(DOME, 0.2, 0.26, METAL);
  rib.lit(sets.add([{ at: [0, 28.6, 15.2], to: [0, 35, 10.6], power: 72, half: 26, core: 0.1, tint: 0.3 }], rib));
  const smallRib = octagonRib(CUPOLA, 0.1, 0.1, METAL);
  const hip = octagonRib(SKIRT, 0.2, 0.2, METAL);
  hip.lit(sets.add([{ at: [0, 19.6, 21.4], to: [0, 23.5, 17], power: 2.6, half: 40, core: 0.1 }], hip));
  const small = towers(1.3, 25, 4.8);
  const top = new Builder();
  spike(top, 0.36, 47.6, S.finial, METAL);
  top.box(-0.4, 0.4, 47.7, 48.4, -0.4, 0.4, METAL);
  const reach = S.portal - (S.domeZ + S.pavilion);
  const cheek = bays(reach, {});
  const pediment_ = gable(12.4, S.eave, 28.6, 0.5, 1.5, 13);
  pediment_.lit(sets.add([
    ...[-1, 1].map((s) => ({ at: [s * 3.0, S.eave + 0.6, 2.4], to: [s * 2.2, 24.4, 0.5], power: 7, half: 34, core: 0.1, tint: 0.2 })),
    ...[-1, 1].map((s) => ({ at: [s * 6.2, S.eave + 0.05, 2.2], to: [s * 6.2, 22.6, 0.7], power: 2.6, half: 32, core: 0.1, tint: 0.2 })),
  ], pediment_));
  for (const s of [-1, 1]) {
    const middle = new THREE.Matrix4().makeTranslation(s * S.dome, 0, S.domeZ);
    const put = (module, angle, radius) => b.stamp(module, m.makeTranslation(0, 0, radius).premultiply(new THREE.Matrix4().makeRotationY(angle)).premultiply(middle), random() * 7);
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      put(pavilion, a, S.pavilion);
      put(face, a, S.apothem);
      put(lantern, a, A);
      for (const r of [rib, smallRib, hip]) put(r, a + Math.PI / 8, 0);
    }
    put(top, 0, 0);
    // 正面に張り出す玄関
    const x = s * S.dome;
    run(x - wide / 2, x + wide / 2, 3, S.portal, false, { dormer: false, depth: 14 });
    for (const e of [-1, 1]) {
      place(cheek, x + (e * wide) / 2, S.portal - reach / 2, (e * Math.PI) / 2);
      place(rail(reach), x + (e * wide) / 2, S.portal - reach / 2, (e * Math.PI) / 2);
      place(small, x + e * (wide / 2 + 0.3), S.portal - 0.3);
    }
    place(pediment_, x, S.portal);
  }
}

// ドームの肩に並ぶ丸い灯り [x, y, z]。光の粒として main.js が置く
export const DOME_GLOBES = [-1, 1].flatMap((s) => Array.from({ length: 8 }, (_, k) => {
  const a = ((k + 0.5) * Math.PI) / 4;
  const r = 12.6 / Math.cos(Math.PI / 8);
  return [s * S.dome + Math.sin(a) * r, 29.2 * S.rise, S.domeZ + Math.cos(a) * r];
}));

export function createStation(renderer, shared) {
  const sets = new LampSets();
  const geometry = assemble(sets).build();
  const lamps = sets.bake(renderer);
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms: { ...shared, ...lamps }, vertexShader: BUILDER_VERT, fragmentShader: STATION_FRAG, side: THREE.DoubleSide }));
  mesh.scale.y = S.rise;
  mesh.frustumCulled = false;
  return mesh;
}
