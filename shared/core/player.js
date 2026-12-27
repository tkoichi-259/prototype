// 1 つの描画関数 render(時刻, 品質) を、ブラウザ再生と動画の書き出しの両方で使う。
//   書き出し: hf-seek を受けるたびに、最高品質でその時刻を描く。時計も UI も持たない
//   ブラウザ: 時計を進めながら、端末の速さに合う品質で描く。止めると最高品質で描き直す

const IDLE_MS = 2500;
const STILL_DELAY_MS = 220;
// 静止画の描き直しに許す時間。遅い GPU で長く塞ぐと、ブラウザが描画を打ち切ることがある
const STILL_LIMIT_MS = 2500;

const ICONS = {
  play: '<path d="M7 4.5v15l12-7.5z"/>',
  pause: '<path d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z"/>',
  expand: '<path d="M4 9V4h5v2H6v3zM15 4h5v5h-2V6h-3zM4 15h2v3h3v2H4zM18 15h2v5h-5v-2h3z"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/**
 * @param {object | (() => Promise<object>)} source 作品の設定。データを読み込んでから決めるときは、設定を返す関数
 * @param {number} work.duration 秒
 * @param {number} work.fps
 * @param {number} [work.posterTime] 動きを減らす設定の人に、最初に見せる時刻
 * @param {{cost: number}[]} work.qualities 軽い順。最後が書き出しと同じ最高品質。cost は描画時間の目安（比だけを使う）
 * @param {() => ((time: number, quality: object) => void) | Promise<Function>} work.create 準備をして描画関数を返す
 */
export async function mountWork(source) {
  const html = document.documentElement;
  try {
    const work = typeof source === "function" ? await source() : source;
    const best = work.qualities.at(-1);
    // 準備で画面が固まる前に、ポスター画像を 1 度表示させる。書き出しでは時計に頼らず、すぐ始める
    if (!html.classList.contains("is-render")) await new Promise((r) => setTimeout(r, 60));
    const render = await work.create();
    let player = null;
    window.addEventListener("hf-seek", (event) => {
      if (player) {
        player.destroy();
        player = null;
      }
      html.classList.add("is-render");
      render(event.detail.time, best);
    });
    if (html.classList.contains("is-render")) render(0, best);
    else player = startPlayer(work, render);
    html.classList.add("is-ready");
    window.workReady.resolve();
  } catch (error) {
    showNotice("作品を表示できませんでした。ページを読み込み直すか、WebGL 2 に対応したブラウザで開いてください。");
    window.workReady.reject(error);
  }
}

function showNotice(text) {
  const p = document.createElement("p");
  p.className = "work-notice";
  p.setAttribute("role", "alert");
  p.textContent = text;
  document.body.append(p);
}

// 端末に合う品質を実測で選ぶ。上げてすぐ間に合わなくなった段には 2 回で見切りをつけ、行き来を繰り返さない
function createGovernor(qualities, budget) {
  let level = 0;
  let average = 0;
  let count = 0;
  const failures = qualities.map(() => 0);
  const move = (to) => {
    level = to;
    count = -2; // 切り替え直後はバッファの作り直しを含むので数えない
    average = 0;
  };
  return {
    get quality() { return qualities[level]; },
    record(ms) {
      if (++count <= 0) return;
      average += (ms - average) / Math.min(count, 12);
      if (count < 8) return;
      const next = qualities[level + 1];
      if (average > budget && level > 0) {
        // しばらく保てていたなら、場面が重くなっただけなので失敗に数えない
        if (count < 90) failures[level]++;
        move(level - 1);
      } else if (count >= 24 && next && failures[level + 1] < 2 && average * (next.cost / qualities[level].cost) < budget * 0.9) move(level + 1);
    },
    // 静止画に使う品質。今の速さから見積もって、待たせすぎない範囲で一番よいもの
    still(measure) {
      const perCost = (average || measure()) / qualities[level].cost;
      return qualities.findLast((q) => q.cost * perCost <= STILL_LIMIT_MS) ?? qualities[level];
    },
  };
}

function startPlayer({ duration, fps, qualities, posterTime = 0 }, render) {
  const html = document.documentElement;
  const governor = createGovernor(qualities, (1000 / fps) * 0.8);
  const lifetime = new AbortController();
  const on = (target, type, fn) => target.addEventListener(type, fn, { signal: lifetime.signal });

  const bar = document.createElement("div");
  bar.className = "work-bar";
  bar.innerHTML = `
    <button type="button" class="work-toggle"></button>
    <input type="range" class="work-seek" min="0" max="${duration}" step="${1 / fps}" value="0" aria-label="再生位置">
    <span class="work-time"></span>
    <button type="button" class="work-full" aria-label="全画面で表示">${icon("expand")}</button>`;
  document.body.append(bar);
  const [toggle, seek, label, full] = bar.children;
  full.hidden = !document.fullscreenEnabled;

  let time = 0;
  let playing = false;
  let frameShown = -1;
  let last = 0;
  let raf = 0;
  let stillTimer = 0;
  let idleTimer = 0;

  const sync = () => {
    seek.value = String(time);
    seek.style.setProperty("--played", `${(time / duration) * 100}%`);
    seek.setAttribute("aria-valuetext", `${clock(time)} / ${clock(duration)}`);
    label.textContent = `${clock(time)} / ${clock(duration)}`;
  };
  const draw = (quality) => {
    const start = performance.now();
    // 動画と同じコマの時刻だけを描く
    frameShown = Math.min(Math.floor(time * fps + 1e-6), Math.round(duration * fps) - 1);
    render(frameShown / fps, quality);
    return performance.now() - start;
  };
  const wake = () => {
    html.classList.remove("is-idle");
    clearTimeout(idleTimer);
    if (playing) idleTimer = setTimeout(() => html.classList.add("is-idle"), IDLE_MS);
  };
  const drawStill = () => {
    clearTimeout(stillTimer);
    stillTimer = setTimeout(() => draw(governor.still(() => draw(governor.quality))), STILL_DELAY_MS);
  };
  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    // 裏のタブから戻ったときや一瞬詰まったときに、場面を飛ばさない
    time = (time + Math.min((now - last) / 1000, 0.25)) % duration;
    last = now;
    if (Math.floor(time * fps + 1e-6) === frameShown) return;
    governor.record(draw(governor.quality));
    sync();
  };
  const setPlaying = (value) => {
    playing = value;
    cancelAnimationFrame(raf);
    clearTimeout(stillTimer);
    toggle.innerHTML = icon(playing ? "pause" : "play");
    toggle.setAttribute("aria-label", playing ? "一時停止" : "再生");
    if (playing) {
      last = performance.now();
      raf = requestAnimationFrame(tick);
    } else drawStill();
    wake();
  };
  const seekTo = (value) => {
    time = Math.min(Math.max(value, 0), duration - 1 / fps);
    draw(governor.quality);
    sync();
    if (!playing) drawStill();
    wake();
  };

  on(toggle, "click", () => setPlaying(!playing));
  on(seek, "input", () => seekTo(Number(seek.value)));
  on(full, "click", () => {
    const change = document.fullscreenElement ? document.exitFullscreen() : html.requestFullscreen();
    change.catch(() => {}); // 利用者かブラウザが断っただけなら、今の表示のまま続ける
  });
  on(window, "keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    wake();
    // ボタン・リンク・シークバーが持つ本来のキー操作を奪わない
    if (event.key === " " && !event.target.closest?.("button, a")) {
      event.preventDefault();
      setPlaying(!playing);
    } else if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && event.target !== seek) {
      seekTo(time + (event.key === "ArrowLeft" ? -1 : 1));
    }
  });
  for (const type of ["pointermove", "pointerdown", "focusin"]) on(window, type, wake);
  on(document.getElementById("stage"), "click", () => setPlaying(!playing));
  on(document.getElementById("stage"), "webglcontextlost", () => {
    setPlaying(false);
    clearTimeout(stillTimer);
    showNotice("描画が中断されました。ページを読み込み直してください。");
  });

  // ?t=12.5 で、その時刻の静止画から始める
  const query = new URLSearchParams(location.search).get("t");
  const asked = query === null || query === "" ? NaN : Number(query);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (Number.isFinite(asked) || reduced) {
    time = Math.min(Math.max(Number.isFinite(asked) ? asked : posterTime, 0), duration - 1 / fps);
    draw(governor.quality);
    setPlaying(false);
  } else {
    draw(governor.quality);
    setPlaying(true);
  }
  sync();

  return {
    destroy() {
      cancelAnimationFrame(raf);
      clearTimeout(stillTimer);
      clearTimeout(idleTimer);
      lifetime.abort();
      bar.remove();
    },
  };
}
