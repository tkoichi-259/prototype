// works.json から一覧を描く。?tag= で絞り込みを共有でき、?drafts=1 で制作中の作品も出る
const $ = (selector) => document.querySelector(selector);
const query = new URLSearchParams(location.search);

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function card(work, longest, eager) {
  const image = el("img", { src: work.preview, alt: "", width: 1280, height: 720, loading: eager ? "eager" : "lazy" });
  // 線の長さは作品の長さに比例する。並べたときに、尺の違いが目で分かる
  const length = el("span", { className: "length" });
  length.style.width = `${(work.durationSec / longest) * 100}%`;
  const link = el("a", { href: `${work.path}index.html` },
    el("span", { className: "frame" }, image),
    length,
    el("h2", {}, work.title),
    el("p", { className: "subtitle" }, work.subtitle),
    el("p", { className: "meta" }, [`${work.durationSec} 秒`, work.tech.join(" / "), work.date.slice(0, 4), work.status === "draft" && "制作中"].filter(Boolean).join("　")));
  return el("li", {}, link);
}

function start(all) {
  const works = all.filter((w) => w.status === "published" || query.get("drafts") === "1").sort((a, b) => b.id.localeCompare(a.id));
  const tags = [...new Set(works.flatMap((w) => w.tags))];
  const longest = Math.max(...works.map((w) => w.durationSec));
  let current = tags.includes(query.get("tag")) ? query.get("tag") : null;

  const buttons = [null, ...tags].map((tag) => {
    const count = tag === null ? works.length : works.filter((w) => w.tags.includes(tag)).length;
    const button = el("button", { type: "button" }, tag ?? "すべて", el("span", { className: "count" }, String(count)));
    button.addEventListener("click", () => {
      current = tag;
      const url = new URL(location.href);
      if (tag === null) url.searchParams.delete("tag");
      else url.searchParams.set("tag", tag);
      history.replaceState(null, "", url);
      show();
    });
    return { tag, button };
  });
  $(".filter").append(...buttons.map((b) => b.button));

  function show() {
    for (const { tag, button } of buttons) button.setAttribute("aria-pressed", String(tag === current));
    const shown = works.filter((w) => current === null || w.tags.includes(current));
    $(".works").replaceChildren(...shown.map((w, i) => card(w, longest, i < 2)));
    $(".message").textContent = shown.length ? "" : "公開中の作品はまだありません。";
  }
  show();
}

try {
  const response = await fetch("works.json");
  if (!response.ok) throw new Error(`works.json: ${response.status}`);
  start((await response.json()).works);
} catch (error) {
  console.error(error);
  $(".message").textContent = "作品の一覧を読み込めませんでした。手元で開くときは、README の手順でローカルサーバーを起動してください。";
}
