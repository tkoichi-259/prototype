#!/usr/bin/env node
// works.json を検査し、README.md の作品一覧表を作り直す。
//   node scripts/build-catalog.mjs          書き換える
//   node scripts/build-catalog.mjs --check  書き換えず、ずれがあれば失敗する
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const START = "<!-- WORKS:START -->";
const END = "<!-- WORKS:END -->";
const STATUS = { published: "公開", draft: "制作中" };

function validate(works) {
  const errors = [];
  const seen = new Set();
  for (const w of works) {
    const at = `${w.id ?? "?"}-${w.slug ?? "?"}`;
    const fail = (message) => errors.push(`${at}: ${message}`);
    if (!/^\d{3}$/.test(w.id)) fail("id は 3 桁の数字にする");
    if (seen.has(w.id)) fail("id が重複している");
    seen.add(w.id);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(w.slug)) fail("slug は小文字英数字とハイフンにする");
    for (const key of ["title", "subtitle"]) if (typeof w[key] !== "string" || !w[key].trim()) fail(`${key} が無い`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(w.date)) fail("date は YYYY-MM-DD にする");
    for (const key of ["durationSec", "fps"]) if (!(w[key] > 0)) fail(`${key} は正の数にする`);
    for (const key of ["tech", "tags"]) if (!Array.isArray(w[key]) || !w[key].length) fail(`${key} を 1 つ以上書く`);
    if (!Object.hasOwn(STATUS, w.status)) fail(`status は ${Object.keys(STATUS).join(" / ")} のどれか`);
    if (w.path !== `works/${at}/`) fail(`path は works/${at}/ にする`);
    if (!w.preview || !statSync(join(ROOT, w.preview), { throwIfNoEntry: false })?.isFile()) fail(`preview が無い: ${w.preview}`);
    const page = join(ROOT, `works/${at}/index.html`);
    if (!existsSync(page)) {
      fail("index.html が無い");
      continue;
    }
    // 書き出しは index.html の値、一覧は works.json の値を使うので、食い違うと尺が嘘になる
    const html = readFileSync(page, "utf8");
    for (const [attribute, key] of [["data-duration", "durationSec"], ["data-fps", "fps"]]) {
      const value = html.match(new RegExp(`${attribute}="([^"]*)"`))?.[1];
      if (Number(value) !== w[key]) fail(`index.html の ${attribute}（${value}）と works.json の ${key}（${w[key]}）が違う`);
    }
  }
  const listed = new Set(works.map((w) => `${w.id}-${w.slug}`));
  for (const d of readdirSync(join(ROOT, "works"), { withFileTypes: true })) {
    if (d.isDirectory() && !listed.has(d.name)) errors.push(`works/${d.name}: works.json に載っていない`);
  }
  return errors;
}

const cell = (text) => String(text).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]).replace(/[\\|[\]]/g, "\\$&").replace(/\s+/g, " ");

function table(works) {
  const rows = [...works].sort((a, b) => b.id.localeCompare(a.id)).map((w) => [
    `<a href="${w.path}"><img src="${w.preview}" width="240" alt=""></a>`,
    `**[${cell(w.title)}](${w.path})**<br>${cell(w.subtitle)}`,
    `${w.durationSec} 秒`,
    cell(w.tech.join(" / ")),
    w.date,
    STATUS[w.status],
  ]);
  return [["", "作品", "長さ", "技術", "日付", "状態"], Array(6).fill("---"), ...rows].map((r) => `| ${r.join(" | ")} |`).join("\n");
}

const check = process.argv.includes("--check");
const { works } = JSON.parse(readFileSync(join(ROOT, "works.json"), "utf8"));
const errors = validate(works);
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
const file = join(ROOT, "README.md");
const readme = readFileSync(file, "utf8");
const from = readme.indexOf(START);
const to = readme.indexOf(END);
if (from < 0 || to < from) {
  console.error(`README.md に ${START} と ${END} が無い`);
  process.exit(1);
}
const next = `${readme.slice(0, from + START.length)}\n${table(works)}\n${readme.slice(to)}`;
if (next === readme) console.log(`README.md は works.json と一致（${works.length} 作品）`);
else if (check) {
  console.error("README.md の一覧が works.json と違う。node scripts/build-catalog.mjs を実行する");
  process.exit(1);
} else {
  writeFileSync(file, next);
  console.log(`README.md の一覧を更新（${works.length} 作品）`);
}
