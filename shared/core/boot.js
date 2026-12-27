// <head> で同期に読む。モジュールは後から実行されるので、「準備完了の約束」を先に登録しておかないと
// 作品の用意が終わる前に書き出しが始まる余地が残る
(() => {
  const render = new URLSearchParams(location.search).get("render") === "1" || Boolean(window.__HF_RENDER_CAPTURE_MODE);
  document.documentElement.classList.toggle("is-render", render);
  window.__hf = window.__hf || {};
  window.__hf.buildReady = window.__hf.buildReady || {};
  window.__hf.buildReady.work = new Promise((resolve, reject) => {
    window.workReady = { resolve, reject };
  });
})();
