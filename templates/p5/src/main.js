// __WORK_TITLE__
// p5.js v2.4.0 のインスタンスモード。renderAt(time) は time だけから 1 コマを描き、前のコマの状態を持ち越さない
import { cubicIO, lerp, mod, prog } from "../../../shared/core/easing.js";
import { mountWork } from "../../../shared/core/player.js";

const DURATION = 8; // index.html の data-duration と揃える
const FPS = 60;
const SEED = 7;
const QUALITIES = [540, 720, 1080].map((height) => ({ height, cost: (height / 1080) ** 2 }));
const W = 1920;
const H = 1080;
const COLOR = { ground: "#efede6", ink: "#1b1d22", line: "#b9b5a8", accent: "#d2452d" };
const CELL = 30;
const HOLD = DURATION / 4;

// 形を小さく描いて画素を読み、升目ごとの濃さ（0〜1）にする。文字でも図形でも同じ扱いにできる
function sampleForm(p, paint) {
  const scale = 0.25;
  const g = p.createGraphics(W * scale, H * scale);
  g.pixelDensity(1);
  g.background(0);
  g.fill(255);
  g.noStroke();
  g.scale(scale);
  paint(g);
  g.loadPixels();
  const levels = [];
  const step = CELL * scale;
  for (let y = 0; y < H * scale; y += step) {
    for (let x = 0; x < W * scale; x += step) {
      let sum = 0;
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) sum += g.pixels[(Math.floor(y + (j * step) / 4) * g.width + Math.floor(x + (i * step) / 4)) * 4];
      levels.push(sum / (16 * 255));
    }
  }
  g.remove();
  return levels;
}

function createSketch(p) {
  // CENTER などの定数は p にだけある。g.CENTER は undefined になり、指定が黙って無視される
  const letter = (str) => (g) => {
    g.textFont("sans-serif");
    g.textStyle(p.BOLD);
    g.textSize(1000);
    g.textAlign(p.CENTER, p.BASELINE);
    g.text(str, W / 2, 900);
  };
  const forms = [letter("A"), (g) => g.circle(W / 2, H / 2, 800), letter("&"), (g) => g.quad(W / 2, 90, W / 2 + 450, H / 2, W / 2, 990, W / 2 - 450, H / 2)].map((paint) => sampleForm(p, paint));
  const columns = W / CELL;

  // 座標は常に 1920×1080 で考える。解像度の違いは pixelDensity が吸収する
  return function renderAt(time) {
    // コマの中で p.random() を使っても同じ値が並ぶように、毎回種から始める
    p.randomSeed(SEED);
    p.background(COLOR.ground);

    // 流れ場: ノイズの向きに沿って短い線をつなぐ。時刻は円周上を回し、最後が最初につながるようにする
    const turn = (time / DURATION) * p.TWO_PI;
    const [u, v] = [Math.cos(turn) * 0.35 + 5, Math.sin(turn) * 0.35 + 5];
    p.noFill();
    p.stroke(COLOR.line);
    p.strokeWeight(1.5);
    for (let i = 0; i < 90; i++) {
      let x = p.random(-100, W);
      let y = p.random(H);
      p.beginShape();
      for (let k = 0; k < 26; k++) {
        p.vertex(x, y);
        const angle = (p.noise(x * 0.0012 + u, y * 0.0012 + v) - 0.5) * 7;
        x += Math.cos(angle) * 16;
        y += Math.sin(angle) * 16;
      }
      p.endShape();
    }

    // 点の升目: 2 つの形の濃さを、場所ごとに少しずつ遅らせて混ぜる
    const step = Math.floor(mod(time, DURATION) / HOLD);
    const local = mod(time, HOLD);
    const [from, to] = [forms[step], forms[(step + 1) % forms.length]];
    p.noStroke();
    for (let n = 0; n < from.length; n++) {
      const c = n % columns;
      const r = Math.floor(n / columns);
      const delay = (c / columns) * 0.45 + p.noise(c * 0.15, r * 0.15) * 0.35;
      const mix = cubicIO(prog(local, 0.75 + delay, 1.2 + delay));
      const level = lerp(from[n], to[n], mix);
      if (level < 0.02) continue;
      const lift = Math.sin(mix * Math.PI);
      p.fill(lift > 0.05 ? COLOR.accent : COLOR.ink);
      p.circle((c + 0.5) * CELL, (r + 0.5) * CELL - lift * 26, CELL * 0.92 * Math.sqrt(level));
    }
  };
}

function create() {
  return new Promise((resolve, reject) => {
    new window.p5((p) => {
      // 準備中の回転アイコンは requestAnimationFrame で動き続けるので、出さない
      p.constructor.loadingAnimation = false;
      p.setup = async () => {
        try {
          p.pixelDensity(1);
          // GPU で描くと縁の画素が実行ごとに変わりうるので、CPU で描かせる
          p.createCanvas(W, H, p.P2D, undefined, { willReadFrequently: true, alpha: false });
          p.noLoop(); // 時計は shared/core/player.js か書き出し側が持つ
          p.randomSeed(SEED);
          p.noiseSeed(SEED);
          const renderAt = createSketch(p);
          resolve((time, { height }) => {
            if (p.pixelDensity() !== height / H) p.pixelDensity(height / H);
            renderAt(time);
          });
        } catch (error) {
          reject(error);
        }
      };
    }, document.getElementById("stage"));
  });
}

mountWork({ duration: DURATION, fps: FPS, posterTime: 0.4, qualities: QUALITIES, create });
