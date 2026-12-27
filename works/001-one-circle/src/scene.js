// 「ひとつの円」の全コマを、時刻 t（秒）だけから決める純粋関数。
// 前のコマの状態も乱数も持たない。ブラウザ（描画）と Node（音の時刻表の書き出し）の両方から読む。

import {
  clamp01, mod, prog, lerp as mix, sineIO, cubicOut, cubicIO, quintOut, quintIO, backOut, spring, ring,
} from "../../../shared/core/easing.js";

export const C = {
  ink: '#0E1330',
  white: '#EDF1F4',
  verm: '#EF3B1F',
  cobalt: '#1C46DC',
  peach: '#F6B9AE',
};

const PI = Math.PI;
const TAU = PI * 2;

// ---- 配置 ----
const HOME = { x: 1380, y: 300, r: 30 }; // 最初と最後の円
const FLOOR = 900;
const DISC = { x: 1290, y: 486, r: 414 }; // 白い円。升目の格子点を兼ねる
const CELL = 216;
const WIND = { x: DISC.x - 2.5 * CELL, y: 618 }; // 列 -3 の中心。縞を巻き取る芯
const MOON = { x: 1330, y: 690, r: 88 };
const RINGS = [0, 120, 250, 410, 600, 830];

// ---- 升目 ----
// 四分円の向き k: 0=左上が要、以後 90 度ずつ時計回り
const kDisc = (i, j) => [[0, 3], [1, 2]][mod(i, 2)][mod(j, 2)];
const isWhite = (i, j) => mod(i + j, 2) === 0;
// 円が割れてできた 4 片の行き先と、着いたときの向き
const PIECES = { '-1,-1': 2, '-2,0': 1, '0,0': 3, '1,1': 0 };

const cellDist = (i, j) => Math.hypot(i + 0.5, j + 0.5);
const colX = (i) => DISC.x + (i + 0.5) * CELL;

export function tileTimes(T, i, j) {
  return {
    fan: T.fan + Math.max(0, cellDist(i, j) - 0.7) * T.fanPerCell,
    w1: T.wave1 + Math.max(0, cellDist(i, j) - 0.7) * T.wave1PerCell,
    w2: T.wave2 + (i + 6 + (j + 3) * 0.4) * T.wave2PerCell,
    w3: T.wave3 + (3 - i) * T.wave3PerCell,
  };
}
export const GRID = { i0: -6, i1: 3, j0: -3, j1: 3 };

function cellSize(T, t) {
  let s = DISC.r;
  s = mix(s, 372, spring(t - T.split1, 1.2, 9));
  s = mix(s, 300, spring(t - T.split2, 1.2, 9));
  s = mix(s, CELL, quintOut(prog(t, T.fan, T.fan + 0.75)));
  return s;
}

// 左上が要の四分円（sweep だけ扇状に開く）。隣と接したとき髪の毛ほどの隙間が出ないよう直辺を 0.6px 出す
function wedge(g, s, sweep) {
  const e = 0.6;
  g.beginPath();
  if (sweep >= PI / 2 - 1e-4) {
    g.moveTo(-e, -e);
    g.lineTo(s, -e);
    g.lineTo(s, 0);
    g.arc(0, 0, s, 0, PI / 2);
    g.lineTo(-e, s);
  } else {
    g.moveTo(0, 0);
    g.arc(0, 0, s, 0, sweep);
  }
  g.closePath();
  g.fill();
}

function fillAll(g, color) {
  g.fillStyle = color;
  g.fillRect(-40, -40, 2000, 1160);
}

function ellipse(g, x, y, rx, ry, rot = 0) {
  g.beginPath();
  g.ellipse(x, y, Math.max(0, rx), Math.max(0, ry), rot, 0, TAU);
  g.fill();
}

// ---- 1. 小さな円 → 着地 → 白い円 ----
function sceneDrop(g, T, t) {
  if (t < T.impact) {
    fillAll(g, C.white);
    let y = HOME.y;
    let sy = 1;
    if (t < T.lift) {
      const p = prog(t, T.crouch, T.lift);
      y += 20 * sineIO(p);
      sy = 1 - 0.2 * sineIO(p);
    } else if (t < T.fall) {
      const p = prog(t, T.lift, T.fall);
      y += mix(20, -84, cubicIO(p) * 0.35 + quintOut(p) * 0.65 * sineIO(clamp01(p * 3)));
      sy = 1 - 0.2 * (1 - clamp01(p * 6)) + 0.2 * Math.sin(PI * clamp01(p * 1.6)) ** 2;
    } else {
      const p = prog(t, T.fall, T.impact);
      const top = HOME.y - 84;
      sy = 1 + 1.15 * p * p;
      y = mix(top, FLOOR - HOME.r * sy, p ** 2.1);
    }
    g.fillStyle = C.verm;
    ellipse(g, HOME.x, y, HOME.r / Math.sqrt(sy), HOME.r * sy);
    return;
  }
  if (t < T.curl) {
    // 着地: 上は薄くつぶれ、下は椀のように広がって床下を塗る
    const u = t - T.impact;
    fillAll(g, C.white);
    g.fillStyle = C.verm;
    const rx = 34 * Math.exp(u * 33);
    const up = 4 + 40 * Math.exp(-u * 42);
    const down = 0.17 * (rx - 34) + 4 * clamp01(u * 60);
    g.beginPath();
    g.ellipse(HOME.x, FLOOR, rx, up, 0, PI, TAU);
    g.ellipse(HOME.x, FLOOR, rx, down, 0, 0, PI);
    g.fill();
    return;
  }
  // 床の線は曲率 0 の円。曲率を上げていくと、残った白が円として閉じる
  fillAll(g, C.verm);
  const p = prog(t, T.curl, T.discClosed);
  const over = ring(t - T.discClosed + 0.14, 1.9, 6.5) * 0.11;
  const c = Math.max(1e-6, (0.35 * p * p + 0.65 * quintIO(p)) * (1 + over));
  // 分割の直前に息を吸う
  const inhale = 1 + 0.035 * sineIO(prog(t, T.split1 - 0.24, T.split1));
  const R = (DISC.r / c) * inhale;
  const x = mix(HOME.x, DISC.x, cubicIO(p));
  const bottom = mix(FLOOR - 4 * (1 - clamp01(p * 8)), FLOOR, p) + (inhale - 1) * DISC.r;
  g.fillStyle = C.white;
  if (R > 60000) g.fillRect(-40, -40, 2000, bottom + 40);
  else ellipse(g, x, bottom - R, R, R);
}

// ---- 2. 分割 → 升目 → 引き伸ばし ----
function sceneGrid(g, T, t) {
  fillAll(g, C.verm);
  const s = cellSize(T, t);
  const X = (i) => DISC.x + i * s;
  const Y = (j) => DISC.y + j * s;

  if (t < T.fan) {
    const e1 = spring(t - T.split1, 1.35, 8.5);
    const e2 = spring(t - T.split2, 1.35, 8.5);
    const breath = 1 + 0.035 * (1 - clamp01((t - T.split1) / 0.1));
    const q = [
      [-1, -1, 2],
      [-1 - e2, 0, 1],
      [0, -1 + e1, 3],
      [e2, e1, 0],
    ];
    g.fillStyle = C.white;
    for (const [i, j, k] of q) {
      g.save();
      g.translate(DISC.x + (i + 0.5) * s * breath, DISC.y + (j + 0.5) * s * breath);
      g.rotate((k * PI) / 2);
      g.translate((-s * breath) / 2, (-s * breath) / 2);
      wedge(g, s * breath, PI / 2);
      g.restore();
    }
    return;
  }

  const squeeze = mix(1, 0.8, cubicIO(prog(t, T.stretch - 0.27, T.stretch)));
  for (let i = GRID.i0 - 1; i <= GRID.i1 + 1; i++) {
    // 列ごとの縦の引き伸ばし。芯の列から左右へ伝わる
    const ts = T.stretch + Math.abs(i + 3) * T.stretchPerCell;
    const e = prog(t, ts, ts + 0.42);
    // 一次の項は、音と同じコマで動き出して見えるため
    const pull = 0.42 * e + 0.58 * cubicIO(e);
    const sy = squeeze * Math.exp(Math.log(170) * pull);
    const yp = mix(540, DISC.y + 4, clamp01(pull * 1.6));
    const mapY = (y) => 540 + (y - yp) * sy;
    for (let j = -7; j <= 7; j++) {
      if (mapY(Y(j + 1)) < -60 || mapY(Y(j)) > 1140) continue;
      const tt = tileTimes(T, i, j);
      const piece = PIECES[`${i},${j}`];
      const kA = kDisc(i, j);
      let sweep = PI / 2;
      let turns = kA;
      let shrink = 0;
      if (piece !== undefined) {
        let d = mod(kA - piece + 1, 4) - 1; // -1..2 の近い回り
        turns = piece + d * backOut(prog(t, tt.fan, tt.fan + 0.5));
      } else {
        const p = prog(t, tt.fan, tt.fan + 0.4);
        if (p <= 0) continue;
        sweep = Math.min(PI / 2, (PI / 2) * backOut(p, 0.9));
      }
      const white = isWhite(i, j);
      const step = (at, dur, amount, back) => {
        const p = prog(t, at, at + dur);
        turns += amount * backOut(p < 1 ? 1 - (1 - p) ** 1.25 : 1, back);
        shrink += 0.17 * Math.sin(PI * p) ** 2;
      };
      step(tt.w1, 0.55, 1, 1.5);
      step(tt.w2, 0.55, white ? 1 : -1, 1.5);
      step(tt.w3, 0.36, -1, 0.9);
      g.save();
      g.translate(X(i + 0.5), 540 + (Y(j + 0.5) - yp) * sy);
      g.scale(1, sy);
      g.rotate((turns * PI) / 2);
      const k = 1 - shrink;
      g.scale(k, k);
      g.translate(-s / 2, -s / 2);
      g.fillStyle = white ? C.white : C.ink;
      wedge(g, s, sweep);
      g.restore();
    }
  }
}

// ---- 3・4. 縞 → 奥行き → 同心円 → 突き抜け ----
const FIELD_END_W = 5200;
export function fieldState(T, t) {
  let w = CELL;
  const steps = [136, 78, 40];
  T.gather.forEach((at, n) => {
    w = mix(w, steps[n], spring(t - at, 1.25, 8));
  });
  const wind = prog(t, T.wind, T.windEnd);
  const windE = 0.3 * sineIO(wind) + 0.7 * cubicIO(wind);
  w = mix(w, 17, windE);
  // 突き抜け: 一度わずかに引いてから、指数で加速する
  const back = sineIO(prog(t, T.windEnd, T.dive + 0.05));
  const d = prog(t, T.dive, T.void);
  w *= Math.exp(-0.16 * back * (1 - d));
  w = Math.exp(mix(Math.log(w), Math.log(FIELD_END_W), d ** 2.1));

  const grow = cubicIO(prog(t, T.gather[1], T.gather[2] + 0.5));
  const calm = 1 - cubicIO(prog(t, T.sway[2] + 0.25, T.wind + 0.3));
  // 位相は拍ごとに押し出され、間で緩む
  let phase = 0.5 * (t - T.gather[1]);
  let bend = 0;
  [T.gather[2], ...T.sway].forEach((at, n) => {
    const e = quintOut(prog(t, at, at + 0.75));
    phase += 1.15 * e;
    bend += (n % 2 ? -1 : 1) * 0.8 * e;
  });
  return {
    center: [WIND.x, WIND.y],
    w,
    invL: 0.19 * windE,
    kappa: windE,
    amp: grow * calm,
    phase,
    bend,
    // 中心の墨の半幅（升の数）と、ほかの墨の縞の残り
    h0: mix(mix(0.5, 0.2, quintOut(prog(t, T.gather[0], T.gather[0] + 0.6))), 0.62, windE),
    inkT: t - T.gather[0],
    duty: mix(0.5, 0.44, windE),
    dutyAmp: 0.24 * grow * calm,
  };
}

function sceneCrescent(g, T, t, onField) {
  if (!onField) fillAll(g, C.ink);
  const e = quintOut(prog(t, T.void - 0.34, T.crescentStill + 0.2));
  if (e <= 0) return;
  // 奥から届く。位置も大きさも同じ比で広がるので、突き抜けの続きに見える
  const x = mix(WIND.x, MOON.x, e);
  const y = mix(WIND.y, MOON.y, e);
  const wax = quintIO(prog(t, T.wax - 0.12, T.hits[0] - 0.02));
  const breath = 1 - 0.22 * sineIO(prog(t, T.hits[0] - 0.26, T.hits[0]));
  const r = MOON.r * e * breath;
  g.fillStyle = C.peach;
  ellipse(g, x, y, r, r);
  const slit = mix(0.3, 0.13, sineIO(prog(t, T.void, T.wax)));
  const off = mix(slit, 2.3, wax) * r;
  g.fillStyle = C.ink;
  ellipse(g, x - off * 0.82, y - off * 0.57, r * 1.02, r * 1.02);
}

// ---- 6. 集まる → 揃う → 吸い込まれて戻る ----
// 象限ごとの柄: 右下=輪、左下=桃、左上=縞、右上=朱。場面 2・3・4 の記憶
const MATERIAL = ['rings', 'peach', 'stripes', 'verm'];
const TURN_A = [2, -3, 3, -2, 3];
const TURN_B = [1, -1, 1, -1, 1];

function sectorPath(g, r0, r1) {
  const e = 0.6;
  g.beginPath();
  g.moveTo(r1, -e);
  g.lineTo(r1, 0);
  g.arc(0, 0, r1, 0, PI / 2);
  g.lineTo(-e, r1);
  if (r0 > 0) {
    g.lineTo(-e, r0 - e);
    g.lineTo(0, r0 - e);
    g.arc(0, 0, r0 - e, PI / 2, 0, true);
    g.lineTo(r0 - e, -e);
  } else g.lineTo(-e, -e);
  g.closePath();
}

function sector(g, r0, r1, q) {
  const m = MATERIAL[q];
  sectorPath(g, r0, r1);
  if (m === 'peach' || m === 'verm') {
    g.fillStyle = C[m];
    g.fill();
    return;
  }
  g.save();
  g.clip();
  // 墨の輪が縁に接する側は、白い下地を 2px 引く。重ねると縁の混ざりが白い線に見える
  const inkAt = (r) => m === 'rings' && mod(r - 10, 20) === 0;
  const w0 = r0 + (inkAt(r0) && mod(r0 - 10, 40) === 0 ? 2 : -2);
  const w1 = r1 - (inkAt(r1) && mod(r1 - 30, 40) === 0 ? 2 : -2);
  g.fillStyle = C.white;
  g.beginPath();
  g.arc(0, 0, w1, -0.1, PI / 2 + 0.1);
  if (r0 > 0) g.arc(0, 0, w0, PI / 2 + 0.1, -0.1, true);
  else g.lineTo(-4, -4);
  g.closePath();
  g.fill();
  if (m === 'stripes') {
    // q=2 で描くと元の座標では縦縞になる
    g.fillStyle = C.cobalt;
    for (let x = 0; x < r1; x += 83) g.fillRect(x, -2, 41.5, r1 + 4);
  } else {
    g.strokeStyle = C.ink;
    g.lineWidth = 20;
    for (let r = 20; r < r1 + 20; r += 40) {
      // 境目に接するだけの輪を描くと、縁に髪の毛ほどの線が残る
      if (r - 10 > r1 - 2 || r + 10 < r0 + 2) continue;
      g.beginPath();
      g.arc(0, 0, r, -0.1, PI / 2 + 0.1);
      g.stroke();
    }
  }
  g.restore();
}

function collapseCenter(T, t) {
  const p = prog(t, T.collapse, T.home);
  const k = p ** 1.9;
  const u = t - T.home;
  // 行き過ぎて、最後のコマまでに完全に止める
  const rest = 1 - sineIO(prog(t, T.duration - 0.75, T.duration - 0.25));
  const o = ring(u, 1.05, 4.6) * rest;
  return {
    x: mix(MOON.x, HOME.x, k) + 14 * o,
    y: mix(MOON.y, HOME.y, k) - 215 * o,
    stretch: 1 + 0.5 * Math.exp(-u * 11) * (u > 0 ? 1 : 0),
    pop: 1 + 0.55 * ring(u, 2.1, 6) * rest,
  };
}

function sceneGather(g, T, t) {
  const cp = prog(t, T.collapse, T.home);
  if (cp >= 1) {
    fillAll(g, C.white);
    const c = collapseCenter(T, t);
    g.fillStyle = C.verm;
    ellipse(g, c.x, c.y, (HOME.r * c.pop) / Math.sqrt(c.stretch), HOME.r * c.pop * c.stretch);
    return;
  }
  const c = collapseCenter(T, t);
  const inhale = sineIO(prog(t, T.inhale, T.collapse));
  if (cp > 0) {
    fillAll(g, C.white);
    g.fillStyle = C.ink;
    const R = mix(1750, HOME.r * 0.6, 1 - (1 - cp) ** 1.35 * (1 - cp ** 3));
    ellipse(g, c.x, c.y, R, R);
  } else fillAll(g, C.ink);

  g.save();
  g.translate(c.x, c.y);
  // 集まった全体の拍動
  let punch = 0;
  T.hits.forEach((h) => {
    punch += 0.05 * ring(t - h, 2.4, 9);
  });
  const Z = (1 + 0.045 * inhale - punch) * (1 - cp ** 1.7);
  g.scale(Z, Z);

  // 桃の円は、最初の一打で膨らんで芯になる
  const core = mix(MOON.r * 0.78, RINGS[1], spring(t - T.hits[0], 1.7, 9));
  if (t < T.hits[0] + 0.5) {
    g.fillStyle = C.peach;
    ellipse(g, 0, 0, core, core);
  }

  for (let k = RINGS.length - 2; k >= 0; k--) {
    const hit = T.hits[k];
    const flight = 0.4;
    const p = prog(t, hit - flight, hit);
    if (k > 0 && p <= 0) continue;
    if (k === 0 && t < hit) continue;
    const e1 = prog(t, T.turn1 + k * T.turnPerRing, T.turn1 + k * T.turnPerRing + 0.44);
    const e2 = prog(t, T.turn2 + (4 - k) * T.turnPerRing, T.turn2 + (4 - k) * T.turnPerRing + 0.44);
    let turns = mix(mix(TURN_A[k], TURN_B[k], backOut(e1, 1.6)), 0, backOut(e2, 1.15));
    turns -= 0.05 * inhale * (k + 1) * 0.5;
    turns += (0.5 + 0.35 * k) * cp ** 2;
    const far = 1 - p ** 1.7;
    for (let q = 0; q < 4; q++) {
      g.save();
      g.rotate(((turns + q) * PI) / 2);
      if (k === 0) {
        // 芯は扇で開く。升目が開いたときと同じ動き
        const sw = (PI / 2) * cubicOut(prog(t, hit + q * 0.03, hit + 0.26 + q * 0.03));
        if (sw < PI / 2 - 1e-4) {
          g.beginPath();
          g.moveTo(0, 0);
          g.arc(0, 0, 400, 0, sw);
          g.closePath();
          g.clip();
        }
        g.scale(core / RINGS[1], core / RINGS[1]);
      } else if (far > 0) {
        const D = far * (1500 + 120 * k);
        g.translate(D * Math.SQRT1_2, D * Math.SQRT1_2);
        const mid = (RINGS[k] + RINGS[k + 1]) * 0.5 * Math.SQRT1_2;
        g.translate(mid, mid);
        g.rotate(-far * 2.4);
        g.translate(-mid, -mid);
      }
      sector(g, RINGS[k], RINGS[k + 1], q);
      g.restore();
    }
  }
  g.restore();
  // 芯の朱の円だけは縮まない。これが最初の円に戻る
  const dot = HOME.r * spring(t - T.hits[0] - 0.05, 1.9, 9);
  g.fillStyle = C.verm;
  ellipse(g, c.x, c.y, dot, dot * (1 + 0.5 * cp ** 3));
}

// 戻り値が null なら 2D だけ、そうでなければ縞の場（シェーダー）の上に 2D を重ねる
export function draw(g, T, time) {
  const t = mod(time, T.duration);
  g.clearRect(-40, -40, 2000, 1160);
  if (t < T.split1) sceneDrop(g, T, t);
  else if (t < T.gather[0]) sceneGrid(g, T, t);
  else if (t < T.void) {
    sceneCrescent(g, T, t, true);
    return fieldState(T, t);
  } else if (t < T.hits[0] - 0.42) sceneCrescent(g, T, t, false);
  else if (t < T.hits[0]) sceneCrescent(g, T, t, false);
  else sceneGather(g, T, t);
  return null;
}

// ---- 音のための出来事。映像と同じ式から時刻と画面上の位置を出す ----
export function events(T) {
  const ev = [];
  const add = (t, type, x = 960, extra = {}) => ev.push({ t: +t.toFixed(5), type, pan: +((x - 960) / 960).toFixed(3), ...extra });
  add(T.lift, 'lift', HOME.x);
  add(T.fall, 'fall', HOME.x, { end: T.impact });
  add(T.impact, 'impact', HOME.x);
  add(T.curl, 'curl', DISC.x, { end: T.discClosed });
  add(T.split1, 'split', DISC.x + 200, { n: 0 });
  add(T.split2, 'split', DISC.x - 300, { n: 1 });
  for (const [type, key] of [['fan', 'fan'], ['wave1', 'w1'], ['wave2', 'w2'], ['wave3', 'w3']]) {
    for (let i = GRID.i0; i <= GRID.i1; i++) {
      for (let j = GRID.j0; j < GRID.j1; j++) add(tileTimes(T, i, j)[key], type, colX(i), { i, j });
    }
  }
  add(T.stretch, 'stretch', WIND.x);
  T.gather.forEach((t, n) => add(t, 'gather', WIND.x, { n }));
  T.sway.forEach((t, n) => add(t, 'sway', n % 2 ? 500 : 1400, { n }));
  add(T.wind, 'wind', WIND.x, { end: T.windEnd });
  add(T.dive, 'dive', WIND.x, { end: T.void });
  // 輪が画面の縁（芯から 1000px）を通り過ぎる時刻
  const cellsAt = (t) => {
    const f = fieldState(T, t);
    return Math.log(1 + (1000 / f.w) * f.invL) / f.invL;
  };
  let prev = cellsAt(T.dive + 0.1);
  for (let t = T.dive + 0.1; t < T.void; t += 1 / 960) {
    const c = cellsAt(t);
    if (Math.floor((c + 1) / 2) < Math.floor((prev + 1) / 2)) add(t, 'pass', (Math.floor(prev) % 4 < 2 ? 1500 : 200), { n: Math.floor((prev + 1) / 2) });
    prev = c;
  }
  add(T.void, 'void', WIND.x);
  add(T.crescentStill, 'crescent', MOON.x);
  add(T.wax, 'wax', MOON.x, { end: T.hits[0] });
  T.hits.forEach((t, n) => add(t, 'hit', MOON.x, { n }));
  for (let k = 0; k < 5; k++) {
    add(T.turn1 + k * T.turnPerRing, 'turn', MOON.x - 500 + k * 200, { n: 0, k });
    add(T.turn2 + (4 - k) * T.turnPerRing, 'turn', MOON.x - 500 + k * 200, { n: 1, k });
  }
  add(T.inhale, 'inhale', MOON.x, { end: T.collapse });
  add(T.collapse, 'collapse', MOON.x, { end: T.home });
  add(T.home, 'home', HOME.x);
  return ev.sort((a, b) => a.t - b.t);
}
