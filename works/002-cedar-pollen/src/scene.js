// 全体の時刻表。すべて時刻 t だけから決まり、前のコマの状態は持たない
import * as THREE from "../../../shared/lib/three/three.module.min.js";
import { mountWork } from "../../../shared/core/player.js";
import { WIDTH, HEIGHT, setResolution, smooth, lerp, Accumulator } from "./lib.js";
import { createBranch } from "./branch.js";
import { createMicro } from "./micro.js";
import { createRidge } from "./ridge.js";
import { createPost } from "./post.js";

const LOOKS = {
  branch: { bloom: 0.13, shafts: 0.34, shaftTint: [1, 0.82, 0.55], exposure: 1.0, saturation: 1.06, contrast: 1.08, lift: [0.002, 0.002, 0.003] },
  micro: { bloom: 0.14, shafts: 0.22, shaftTint: [1, 0.8, 0.5], exposure: 1.05, saturation: 1.05, contrast: 1.1, lift: [0.001, 0.003, 0.004] },
  ridge: { bloom: 0.1, shafts: 0.2, shaftTint: [1, 0.9, 0.7], exposure: 1.28, saturation: 1.14, contrast: 1.1, lift: [0, 0, 0] },
};
const ACTS = [{ name: "branch", until: 15.9 }, { name: "micro", until: 26.1 }, { name: "ridge", until: Infinity }];
// 幕ごとの [高さ, 1 コマに重ねる枚数]。大きくボケる花粉粒は、少ないと輪郭が年輪のように割れて見える。
// 最後の段が書き出しと静止画の品質で、手前は再生中に端末の速さで選ぶ。枝と山は頂点の処理が重く、
// 解像度を下げてもあまり速くならないため枚数を先に削り、粒の幕は逆に枚数を残す。cost は実測した時間の比
const QUALITIES = [
  { cost: 1, branch: [540, 1], micro: [540, 6], ridge: [540, 1] },
  { cost: 1.1, branch: [720, 1], micro: [540, 11], ridge: [720, 1] },
  { cost: 1.35, branch: [1080, 1], micro: [540, 13], ridge: [720, 1] },
  { cost: 2, branch: [1080, 2], micro: [720, 16], ridge: [1080, 1] },
  { cost: 3.2, branch: [1080, 4], micro: [1080, 18], ridge: [1080, 2] },
  { cost: 5.5, branch: [1080, 8], micro: [1080, 28], ridge: [1080, 5] },
  { cost: 24, branch: [1080, 32], micro: [1080, 80], ridge: [1080, 20] },
];
const CUTS = [{ from: 15.3, to: 16.5 }, { from: 25.5, to: 26.7 }];

const fade = (t) => (0.25 + 0.75 * smooth(0, 1.4, t)) * (1 - smooth(37.9, 39.95, t));

function blendLooks(a, b, p) {
  const mixValue = (x, y) => (Array.isArray(x) ? x.map((v, i) => lerp(v, y[i], p)) : lerp(x, y, p));
  const out = {};
  for (const key of Object.keys(LOOKS.branch)) out[key] = mixValue(a[key], b[key]);
  return { ...out, fade: a.fade, sun: a.sun.clone().lerp(b.sun, p) };
}

async function build() {
  const canvas = document.getElementById("stage");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(1);
  renderer.setSize(WIDTH, HEIGHT, false);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(0x000000, 1);
  // 既定では警告だけになり、黒画面のまま書き出しが通ってしまう
  renderer.debug.onShaderError = (context, program, vertex, fragment) => {
    throw new Error([vertex, fragment].map((s) => context.getShaderInfoLog(s)).join("\n"));
  };

  const accumulator = new Accumulator(renderer);
  // 32 ビットの加算合成ができない GPU（スマートフォンに多い）では、例外が出ずに真っ黒になるので 16 ビットにする
  const type = renderer.extensions.has("EXT_float_blend") ? THREE.FloatType : THREE.HalfFloatType;
  const target = () => new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { type, depthBuffer: false, generateMipmaps: false });
  const hdr = [target(), target()];
  const { post, resize: resizePost } = createPost(renderer);
  const acts = { branch: createBranch(renderer, accumulator), micro: createMicro(renderer, accumulator), ridge: createRidge(renderer, accumulator) };

  const gl = renderer.getContext();
  const pixel = new Uint8Array(4);
  const projected = new THREE.Vector3();

  function sunOnScreen(act, t) {
    const view = act.lens(t);
    act.camera.fov = view.fov;
    act.camera.position.copy(view.position);
    act.camera.lookAt(view.target);
    act.camera.updateProjectionMatrix();
    act.camera.updateMatrixWorld();
    projected.copy(act.sun).multiplyScalar(1000).add(view.position).project(act.camera);
    return new THREE.Vector2(projected.x * 0.5 + 0.5, projected.y * 0.5 + 0.5);
  }

  return function renderAt(time, quality) {
    const t = Math.min(Math.max(time, 0), 40);
    // 幕の継ぎ目では前後の幕を両方描き、同じ向きのズームでつなぐ
    const next = CUTS.findIndex(({ from, to }) => t >= from && t < to);
    const index = ACTS.findIndex(({ until }) => t < until);
    const frame = Math.round(t * 30);
    const [height] = quality[ACTS[index].name];
    if (height !== HEIGHT) {
      setResolution(height);
      renderer.setSize(WIDTH, HEIGHT, false);
      for (const h of hdr) h.setSize(WIDTH, HEIGHT);
      accumulator.resize();
      resizePost();
    }
    const draw = (i, target) => acts[ACTS[i].name].render(target, t, quality[ACTS[i].name][1]);
    const lookOf = (i) => ({ ...LOOKS[ACTS[i].name], sun: sunOnScreen(acts[ACTS[i].name], t), fade: fade(t) });
    if (next < 0) {
      draw(index, hdr[0]);
      post(hdr[0], null, 0, lookOf(index), frame);
    } else {
      const { from, to } = CUTS[next];
      const p = smooth(from, to, t);
      draw(next, hdr[0]);
      draw(next + 1, hdr[1]);
      post(hdr[0], hdr[1], p, blendLooks(lookOf(next), lookOf(next + 1), p), frame);
    }
    // 1 画素を読み戻して描画を終わらせる。gl.finish() は完了前に戻ることがある
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  };
}

mountWork({ duration: 40, fps: 30, posterTime: 9, qualities: QUALITIES, create: build });
