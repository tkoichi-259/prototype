#!/usr/bin/env bash
# 雛形から次の番号の作品を作り、works.json と README.md に「制作中」として載せる。
#   ./scripts/new-work.sh my-sketch --template p5 --title "作品名"
# --template は canvas-motion・three-video・p5 のどれか
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)

usage() { echo "Usage: $0 <slug> --template three-video|canvas-motion|p5 --title \"作品名\"" >&2; exit 2; }

slug="" template="" title=""
while (($#)); do
  case $1 in
    --template) template=${2-}; shift 2 || usage ;;
    --title) title=${2-}; shift 2 || usage ;;
    -*) usage ;;
    *) [[ -z $slug ]] || usage; slug=$1; shift ;;
  esac
done
[[ $slug =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || { echo "slug は小文字英数字とハイフンにする: '$slug'" >&2; usage; }
[[ $template == three-video || $template == canvas-motion || $template == p5 ]] || usage
[[ -n ${title// /} ]] || usage
[[ $title != *[[:cntrl:]]* ]] || { echo "題名に改行やタブを入れない" >&2; usage; }

ROOT=$root SLUG=$slug TEMPLATE=$template TITLE=$title node --input-type=module <<'JS'
import { cpSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const { ROOT, SLUG, TEMPLATE, TITLE } = process.env;
const file = join(ROOT, "works.json");
const catalog = JSON.parse(readFileSync(file, "utf8"));
if (catalog.works.some((w) => w.slug === SLUG)) {
  console.error(`同じ slug の作品がある: ${SLUG}`);
  process.exit(1);
}
const id = String(Math.max(0, ...catalog.works.map((w) => Number(w.id))) + 1).padStart(3, "0");
const name = `${id}-${SLUG}`;
const dir = join(ROOT, "works", name);
if (existsSync(dir)) {
  console.error(`すでにある: works/${name}`);
  process.exit(1);
}
const now = new Date();
const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
const html = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// 雛形で試しに書き出した動画は持ち込まない
cpSync(join(ROOT, "templates", TEMPLATE), dir, { recursive: true, filter: (p) => !/[\\/]renders[\\/](?!\.gitkeep$)/.test(p) && !p.includes("__pycache__") });
for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !/\.(html|js|md|py)$/.test(entry.name)) continue;
  const path = join(entry.parentPath, entry.name);
  const title = entry.name.endsWith(".html") ? html(TITLE) : TITLE;
  const text = readFileSync(path, "utf8");
  writeFileSync(path, text.replaceAll("__WORK_TITLE__", () => title).replaceAll("__WORK_NAME__", name).replaceAll("__WORK_SLUG__", SLUG));
}
const page = readFileSync(join(dir, "index.html"), "utf8");
const number = (attribute) => Number(page.match(new RegExp(`${attribute}="([^"]*)"`))[1]);
catalog.works.push({
  id, slug: SLUG, title: TITLE, subtitle: "（ひとことの説明）", date,
  durationSec: number("data-duration"), fps: number("data-fps"),
  tech: { "three-video": ["Three.js", "GLSL"], "canvas-motion": ["Canvas 2D"], p5: ["p5.js"] }[TEMPLATE],
  tags: TEMPLATE === "three-video" ? ["3D"] : ["モーショングラフィックス"],
  preview: `works/${name}/preview/poster.jpg`, path: `works/${name}/`, status: "draft",
});
// 短い配列は 1 行にまとめ、手で書いた行と同じ形を保つ
const json = JSON.stringify(catalog, null, 2).replace(/\[\s+((?:"[^"\n]*",?\s+)+)\]/g, (_, items) => `[${items.trim().replace(/,\s+/g, ", ")}]`);
writeFileSync(file, `${json}\n`);
console.log(`作成: works/${name}/`);
JS
node "$root/scripts/build-catalog.mjs"
