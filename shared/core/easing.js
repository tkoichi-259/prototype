// 時刻 → 値の変換だけを置く。どれも純粋関数で、前のコマの状態を持たない

export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a, b, p) => a + (b - a) * p;
export const mod = (a, n) => ((a % n) + n) % n;
// a〜b の区間を 0〜1 に写す
export const prog = (t, a, b) => clamp01((t - a) / (b - a));
export const smooth = (a, b, v) => { const p = clamp01((v - a) / (b - a)); return p * p * (3 - 2 * p); };

export const sineIO = (p) => 0.5 - 0.5 * Math.cos(Math.PI * p);
export const cubicOut = (p) => 1 - (1 - p) ** 3;
export const cubicIO = (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2);
export const quintOut = (p) => 1 - (1 - p) ** 5;
export const quintIO = (p) => (p < 0.5 ? 16 * p ** 5 : 1 - (-2 * p + 2) ** 5 / 2);
export const backOut = (p, s = 1.4) => 1 + (s + 1) * (p - 1) ** 3 + s * (p - 1) ** 2;

// u 秒前に打たれて 1 に収まるばね。u<0 は 0
export const spring = (u, f = 1.5, d = 9) => (u <= 0 ? 0 : 1 - Math.exp(-d * u) * Math.cos(Math.PI * 2 * f * u));
// u 秒前に打たれて 0 に戻る揺れ
export const ring = (u, f, d) => (u <= 0 ? 0 : Math.exp(-d * u) * Math.sin(Math.PI * 2 * f * u));

// [[時刻, 値], ...] を通る滑らかな折れ線（Catmull-Rom）。カメラの経由点に使う
export function track(keys) {
  const last = keys.length - 1;
  const slope = (j) => (j === 0 || j === last ? 0 : (keys[j + 1][1] - keys[j - 1][1]) / (keys[j + 1][0] - keys[j - 1][0]));
  return (t) => {
    if (t <= keys[0][0]) return keys[0][1];
    if (t >= keys[last][0]) return keys[last][1];
    let i = 0;
    while (t > keys[i + 1][0]) i++;
    const [t1, p1] = keys[i];
    const [t2, p2] = keys[i + 1];
    const h = t2 - t1;
    const u = (t - t1) / h;
    const u2 = u * u;
    const u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * p1 + (u3 - 2 * u2 + u) * h * slope(i) + (3 * u2 - 2 * u3) * p2 + (u3 - u2) * h * slope(i + 1);
  };
}
