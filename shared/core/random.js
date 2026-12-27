// Math.random は書き出しのワーカーごとに値が変わり、分割の境目で絵が飛ぶ。乱数は必ず種から作る
export function mulberry32(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

// 0〜1 を偏りなく埋める固定の並び（Halton 列）。サブフレームや画素内のずらしに使う
export function radicalInverse(i, base) {
  let f = 1;
  let r = 0;
  for (let n = i; n > 0; n = Math.floor(n / base)) { f /= base; r += f * (n % base); }
  return r;
}
