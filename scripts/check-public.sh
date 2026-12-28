#!/usr/bin/env bash
# 公開してよい状態かを機械的に確かめる。1 つでも NG なら終了コード 1。push の前と CI で必ず実行する。
# 検索する語は、このファイル自身が引っかからないように途中で切って書いている。
set -uo pipefail
export LC_ALL=C
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root" || exit 1

ACCOUNT="tkoichi-259"
EMAIL="9875633+$ACCOUNT@""users.noreply.github.com"
MAX_BYTES=$((5 * 1024 * 1024))
# メールアドレスの検査の例外。パス・中身の SHA-256・アドレスの 3 つがすべて一致する通常ファイルだけを除く。
# - p5.js v2.4.0 の本体: LGPL-2.1 のため、未改変の独立したファイルとして配布する。その同梱部品の著作権表記に
#   作者の公開済みアドレスが 1 件ある。消すと本体を改変することになる
# - この検査の公開済みの旧版 2 つ: 公開用アドレスを変数でつないで書いた行が、別のアドレスに見える。
#   push した履歴は書き換えられないため、その版に限って除く
MAIL_EXCEPTIONS=(
  "shared/lib/p5/p5.min.js 52f7ebada940f4dfdaf5aef0026e42ed15681d5c41d4f2cb819ba38b119fd9f2 utatane.tea@""gmail.com"
  "scripts/check-public.sh 13403f72f73da6aca397d35af2a6d33f17e8a544be21ce5ebdd111a54f7f2c3f 9875633+\$ACCOUNT@""users.noreply.github.com"
  "scripts/check-public.sh 9ba535893d45eb3d0e8eb14cd3d3f8ad1ee22d690fdb5c9b6b96938e66929a0e 9875633+\$ACCOUNT@""users.noreply.github.com"
)
failed=0

# 標準入力が空なら OK、何かあればその行を見せて NG。
# パイプの右側に置くとサブシェルになって failed が消えるので、必ず < <(...) で渡す
expect_empty() {
  local found
  found=$(head -20)
  if [[ -z $found ]]; then echo "OK   $1"; else
    echo "NG   $1"
    printf '%s\n' "$found" | cut -c1-200 | sed 's/^/       /'
    failed=1
  fi
}

files=()
while IFS= read -r -d '' f; do files+=("$f"); done < <(git ls-files -z)
if ((${#files[@]} == 0)); then
  echo "NG   追跡対象のファイルが無い。git add してから実行する"
  exit 1
fi
if ! git rev-parse -q --verify HEAD >/dev/null; then
  echo "NG   コミットがまだ無い"
  exit 1
fi

# 消したファイルも履歴には残って公開されるため、過去の差分・件名・ファイル名も調べる。
# 先に最後まで読み出しておく。読めない履歴を「何も見つからない」と取り違えないため
tmp=$(mktemp -d) || exit 1
trap 'rm -rf "$tmp"' EXIT
history() { git -c core.quotePath=false log --all -m --root "$@"; }
# 注釈付きタグのオブジェクト。タグが別のタグを指すときは、公開で一緒に送られる内側のタグも、タグでないものに着くまでたどる
annotated_tags() {
  local type oid
  git for-each-ref --format='%(objecttype) %(objectname)' | while read -r type oid; do
    while [[ $type == tag ]]; do
      echo "$oid"
      { read -r _ oid && read -r _ type; } < <(GIT_NO_REPLACE_OBJECTS=1 git cat-file tag "$oid") || exit 1
    done
  done
}
# -m が無いと、マージで衝突を直したときに入った内容が差分に出ない
if [[ $(git rev-parse --is-shallow-repository) != false ]] ||
  ! history -p --text --no-ext-diff --no-textconv --format='%s%n%b' >"$tmp/history" ||
  ! git diff --cached -p --text --no-ext-diff --no-textconv >>"$tmp/history" || # 次のコミットに入る内容
  ! history --name-only --format= >"$tmp/names" ||
  ! git rev-list --all --objects >"$tmp/objects" ||
  ! annotated_tags >"$tmp/tags"; then
  echo "NG   履歴を最後まで読めない（浅いクローンか、壊れたリポジトリ）"
  exit 1
fi
printf '%s\n' "${files[@]}" >>"$tmp/names"

names() { sed '/^$/d' "$tmp/names" | sort -u; }
# 公開アカウント名は本人の語を含むので、先に取り除く
search() {
  local f
  for f in "${files[@]}"; do
    [[ -f $f ]] && sed "s/$ACCOUNT//g" "$f" | grep -aEno "$@" | sed "s|^|$f:|"
  done
  names | sed "s/$ACCOUNT//g" | grep -aEo "$@" | sed 's|^|(ファイル名) |'
  sed "s/$ACCOUNT//g" "$tmp/history" | grep -aEo "$@" | sort -u | sed 's|^|(履歴) |'
}
# 作業ツリー・ステージ・全コミットのファイルと、ファイル名・コミット文・注釈付きタグから、公開用以外のメールアドレスを探す。
# search を使わない理由: 差分からは元のファイルの中身とパスが決まらず、アカウント名を消すと別のアドレスが
# 公開用に化けうる。grep と sed の方言の差も避けられるので Node で読む
emails() {
  EMAIL=$EMAIL TAGS=$tmp/tags MAIL_EXCEPTIONS=$(printf '%s\n' "${MAIL_EXCEPTIONS[@]}") GIT_NO_REPLACE_OBJECTS=1 node -e '
    const { lstatSync, readFileSync, readlinkSync } = require("fs");
    const { execFileSync } = require("child_process");
    const git = (args, input) => execFileSync("git", args, { input, maxBuffer: Infinity });
    // 中身も名前も 1 バイト 1 文字で扱う。文字コードの解釈で字が変わらないようにするため
    const list = (args) => git(args).toString("latin1").split("\0").filter(Boolean);
    const lines = (args) => git(args).toString("latin1").split("\n").filter(Boolean);
    const sha256 = (body) => require("crypto").createHash("sha256").update(body).digest("hex");
    const exceptions = process.env.MAIL_EXCEPTIONS.split("\n").filter(Boolean).map((line) => line.split(" "));

    // アドレスに使える文字の続きを丸ごと取り出し、その全体を比べる。前後に何かが続く文字列は、
    // 中に公開用のアドレスを含んでいても一致しない。先に分けるのは、アドレスの外だと決まるものだけ:
    // パスと URL の区切り（/ と ?名前=）と、ドメインの末尾になり得ない文末の . ! ?
    const found = new Set();
    function scan(where, path, body, isException = () => false) {
      const words = body.toString("latin1").match(/[A-Za-z0-9.!#$%&*+\/=?^_{|}~@-]+/g) ?? [];
      for (const part of words.flatMap((word) => word.split(/\/|[?&][A-Za-z0-9_.-]+=/))) {
        const word = part.replace(/[.!?]+$/, "");
        if (!word.includes("@") || !/[A-Za-z0-9._%+-]@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/.test(word)) continue;
        if (word !== process.env.EMAIL && !isException(word)) found.add(where + Buffer.from(path + ": " + word, "latin1").toString());
      }
    }
    function scanFile(where, path, regular, body) {
      let hash;
      scan(where, path, body, (word) => regular && exceptions.some(([p, h, address]) => p === path && address === word && h === (hash ??= sha256(body))));
    }

    // 同じ中身が別のパスにもあるとき rev-list --objects は 1 つしか返さないので、コミットごとにツリーを開く
    const entries = new Map(), names = new Set();
    const add = (where, mode, oid, path) => {
      names.add(path);
      if (mode !== "160000") entries.set([where, mode, oid, path].join("\0"), { where, regular: mode.startsWith("100"), oid, path });
    };
    for (const line of list(["ls-files", "-s", "-z"])) {
      const [, mode, oid, path] = line.match(/^(\d+) (\w+) \d\t([^]*)$/);
      add("(ステージ) ", mode, oid, path);
    }
    for (const tree of new Set(lines(["log", "--all", "--format=%T"]))) {
      for (const line of list(["ls-tree", "-r", "-z", "--full-tree", tree])) {
        const [, mode, oid, path] = line.match(/^(\d+) \w+ (\w+)\t([^]*)$/);
        add("(履歴) ", mode, oid, path);
      }
    }
    // コミットの作成者は別の項目で調べるので、本文だけを見る。注釈付きタグはヘッダーも含めた全体を見る
    const tags = new Set(readFileSync(process.env.TAGS, "latin1").split("\n").filter(Boolean));
    const messages = new Set([...lines(["rev-list", "--all"]), ...tags]);

    const objects = new Map(), oids = [...new Set([...[...entries.values()].map((e) => e.oid), ...messages])];
    const batch = git(["cat-file", "--batch"], oids.join("\n") + "\n");
    for (let at = 0, n = 0; n < oids.length; n++) {
      const end = batch.indexOf(10, at), [oid, , size] = batch.toString("latin1", at, end).split(" ");
      if (oid !== oids[n] || !/^\d+$/.test(size)) throw new Error("git のオブジェクトを読めない: " + oids[n]);
      objects.set(oid, batch.subarray(end + 1, end + 1 + Number(size)));
      at = end + 2 + Number(size);
    }
    for (const { where, regular, oid, path } of entries.values()) scanFile(where, path, regular, objects.get(oid));
    for (const oid of messages) {
      const body = objects.get(oid);
      scan("(コミット文・タグ) ", oid.slice(0, 7), tags.has(oid) ? body : body.subarray(body.indexOf("\n\n") + 2));
    }
    for (const path of names) scan("(ファイル名) ", path, Buffer.from(path, "latin1"));

    for (const path of new Set(list(["ls-files", "-z"]))) {
      const file = Buffer.from(path, "latin1");
      let stat;
      try {
        stat = lstatSync(file);
      } catch (error) {
        // 実体が無いことは large_or_missing が NG にする。ステージの中身は上で調べ終えている
        if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
      }
      if (stat?.isFile()) scanFile("", path, true, readFileSync(file));
      else if (stat?.isSymbolicLink()) scan("", path, readlinkSync(file, { encoding: "buffer" }));
    }
    if (found.size) console.log([...found].join("\n"));
  ' 2>&1 || echo "メールアドレスの検査が最後まで動かなかった"
}
large_or_missing() {
  local f bytes
  for f in "${files[@]}"; do
    [[ -f $f ]] || { echo "$f: 追跡中だが実体が無い"; continue; }
    bytes=$(wc -c <"$f")
    ((bytes <= MAX_BYTES)) || echo "$f: $bytes バイト"
  done
  git cat-file --batch-check='%(objecttype) %(objectsize) %(rest)' <"$tmp/objects" |
    awk -v max="$MAX_BYTES" '$1 == "blob" && $2 > max { print "(履歴) " $3 ": " $2 " バイト" }'
}
catalog() { node scripts/build-catalog.mjs --check 2>&1 >/dev/null || echo "build-catalog.mjs --check が失敗"; }
untracked_works() {
  local f
  node -e 'for (const w of JSON.parse(require("fs").readFileSync("works.json", "utf8")).works) console.log(`${w.path}index.html\n${w.preview}`)' 2>&1 |
    while IFS= read -r f; do git ls-files --error-unmatch -- "$f" >/dev/null 2>&1 || echo "$f"; done
}
# 台帳に載せた報告やデータの入れ忘れは、公開した後のリンク切れになる
benchmarks() {
  node -e '
    const { readFileSync } = require("fs"), { posix } = require("path");
    const tracked = require("child_process").execFileSync("git", ["ls-files", "-z", "benchmarks"], { encoding: "utf8" }).split("\0").filter(Boolean);
    const need = (from, path) => {
      const target = posix.normalize(posix.join(posix.dirname(from), path));
      if (!tracked.includes(target)) console.log(`${from}: ${path} が git に無い`);
    };
    for (const file of tracked) {
      const text = readFileSync(file, "utf8");
      if (file.endsWith(".json")) try { JSON.parse(text); } catch (e) { console.log(`${file}: ${e.message}`); }
      if (file.endsWith(".md")) for (const [, path] of text.matchAll(/\]\((?![a-z]+:|#)([^)#\s]+)/g)) need(file, path);
    }
    const ledger = "benchmarks/benchmarks.json";
    for (const b of JSON.parse(readFileSync(ledger, "utf8")).benchmarks)
      for (const path of [b.path, b.methodology, b.data, ...b.reports.map((r) => r.path)]) need(ledger, path);
  ' 2>&1 || echo "benchmarks/ の検査が最後まで動かなかった"
}
local_email() {
  local value
  value=$(git config --local user.email)
  [[ $value == "$EMAIL" ]] || echo "git config --local user.email が '$value'。$EMAIL にする"
}
# GitHub の画面でマージしたコミットだけは、コミッターが GitHub 自身になる
commit_emails() { git log --all --format='%h %ae %ce' | awk -v e="$EMAIL" -v g="noreply@""github.com" '$2 != e || ($3 != e && $3 != g)'; }
commit_names() { git log --all --format='%h author %an%n%h committer %cn' | awk -v a="$ACCOUNT" '!($3 == a && NF == 3) && !($2 == "committer" && $3 == "GitHub" && NF == 3)'; }
# タグの作成者。GitHub の画面で作るタグは注釈なしなので、GitHub 名義は認めない
tag_authors() {
  local oid
  while read -r oid; do
    GIT_NO_REPLACE_OBJECTS=1 git cat-file tag "$oid" | awk -v id="${oid:0:7}" -v who="tagger $ACCOUNT <$EMAIL> " '
      /^$/ { exit }
      /^tagger / { n++; line = $0; if (index($0, who) == 1 && substr($0, length(who) + 1) ~ /^[0-9]+ [+-][0-9]+$/) ok++ }
      END { if (n != 1 || ok != 1) print id " " (n ? line : "tagger が無い") }'
  done < <(sort -u "$tmp/tags")
}
signatures() { git log --all --format='%h %B' | grep -aiE "co-auth""ored-by|generated (with|by)|cla""ude|anthro""pic|codex|copilot"; }

expect_empty "このマシンに固有のパスが無い" < <(search "/(Us""ers|ho""me)/[^[:space:]\"'\`)]{0,60}|creative""-studio")
expect_empty "個人名・所属が無い" < <(search -i "ko""ichi|tsu""yama|dot""-plus")
expect_empty "メールアドレスが無い" < <(emails)
expect_empty "秘密情報の形をした文字列が無い" < <(search "gh[opsur]""_[A-Za-z0-9]{16,}|github""_pat_[A-Za-z0-9_]{16,}|(^|[^A-Za-z0-9])sk""-[A-Za-z0-9_-]{16,}|(AK|AS)""IA[A-Z0-9]{16}|xox[abprs]""-[A-Za-z0-9-]{10,}|BEGIN [A-Z ]*PRIV""ATE KEY")
expect_empty "環境変数のファイルが無い" < <(names | grep -E '(^|/)\.env')
expect_empty "動画・音声のファイルが無い" < <(names | grep -iE '\.(mp4|mov|m4v|webm|wav|aiff?|mp3|flac)$')
expect_empty "5 MB を超えるファイルが無い" < <(large_or_missing)
expect_empty "works.json と README.md が一致し、作品と画像が実在する" < <(catalog)
expect_empty "作品のページと画像が git に入っている" < <(untracked_works)
expect_empty "benchmarks/ の JSON が正しく、リンク先が git に入っている" < <(benchmarks)
if [[ -n ${CI-} ]]; then echo "--  このリポジトリの user.email は CI では調べない"; else
  expect_empty "このリポジトリの user.email が公開用" < <(local_email)
fi
expect_empty "全コミットのメールが公開用" < <(commit_emails)
expect_empty "全コミットの名前が公開用" < <(commit_names)
expect_empty "全注釈付きタグの作成者が公開用" < <(tag_authors)
expect_empty "コミット文に AI の署名が無い" < <(signatures)

if ((failed)); then echo "結果: NG（公開しない）"; else echo "結果: すべて PASS"; fi
exit "$failed"
