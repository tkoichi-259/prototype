// __WORK_TITLE__
// draw(g, time) は time だけから 1 コマを描く。前のコマの状態を持ち越さない
import { backOut, mod, prog, sineIO } from "../../../shared/core/easing.js";
import { mountWork } from "../../../shared/core/player.js";

const DURATION = 8; // index.html の data-duration と揃える
const FPS = 60;
const QUALITIES = [540, 720, 1080].map((height) => ({ height, cost: (height / 1080) ** 2 }));
const COLOR = { ground: "#e8ebe9", ink: "#17221d", accent: "#1f7a4d" };

// 座標は常に 1920×1080 で考える。解像度の違いは呼び出し側が吸収する
function draw(g, time) {
  g.fillStyle = COLOR.ground;
  g.fillRect(0, 0, 1920, 1080);
  const columns = 12;
  const rows = 6;
  for (let i = 0; i < columns; i++) {
    for (let j = 0; j < rows; j++) {
      // 左上から右下へ、少しずつ遅れて開いて閉じる
      const t = mod(time - (i + j) * 0.12, DURATION);
      const open = backOut(prog(t, 0.4, 1.3)) * (1 - sineIO(prog(t, 4.6, 5.6)));
      const turn = sineIO(prog(t, 2.2, 3.4)) * Math.PI;
      g.save();
      g.translate(960 + (i - (columns - 1) / 2) * 132, 540 + (j - (rows - 1) / 2) * 132);
      g.rotate(turn + ((i + j) % 2) * (Math.PI / 2));
      g.fillStyle = (i * 5 + j * 3) % 11 === 0 ? COLOR.accent : COLOR.ink;
      g.beginPath();
      g.arc(0, 0, 8 + 50 * Math.max(0, open), 0, Math.PI + Math.PI * (1 - Math.min(1, Math.max(0, open))));
      g.fill();
      g.restore();
    }
  }
}

function create() {
  const canvas = document.getElementById("stage");
  const g = canvas.getContext("2d");
  return function render(time, { height }) {
    if (canvas.height !== height) {
      canvas.width = (height * 16) / 9;
      canvas.height = height;
    }
    g.setTransform(height / 1080, 0, 0, height / 1080, 0, 0);
    draw(g, time);
  };
}

mountWork({ duration: DURATION, fps: FPS, posterTime: 2.8, qualities: QUALITIES, create });
