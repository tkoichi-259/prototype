#!/usr/bin/env bash
# 公開してよい状態かを機械的に確かめる。1 つでも NG なら終了コード 1。push の前と CI で必ず実行する。
# 検索する語は、このファイル自身が引っかからないように途中で切って書いている。
set -uo pipefail
export LC_ALL=C
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root" || exit 1

ACCOUNT="tkoichi-259"
EMAIL="9875633+$ACCOUNT@users.noreply.github.com"
MAX_BYTES=$((5 * 1024 * 1024))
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
# -m が無いと、マージで衝突を直したときに入った内容が差分に出ない
if [[ $(git rev-parse --is-shallow-repository) != false ]] ||
  ! history -p --text --no-ext-diff --no-textconv --format='%s%n%b' >"$tmp/history" ||
  ! git diff --cached -p --text --no-ext-diff --no-textconv >>"$tmp/history" || # 次のコミットに入る内容
  ! history --name-only --format= >"$tmp/names" ||
  ! git rev-list --all --objects >"$tmp/objects"; then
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
signatures() { git log --all --format='%h %B' | grep -aiE "co-auth""ored-by|generated (with|by)|cla""ude|anthro""pic|codex|copilot"; }

expect_empty "このマシンに固有のパスが無い" < <(search "/(Us""ers|ho""me)/[^[:space:]\"'\`)]{0,60}|creative""-studio")
expect_empty "個人名・所属が無い" < <(search -i "ko""ichi|tsu""yama|dot""-plus")
expect_empty "メールアドレスが無い" < <(search "[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}" | grep -aFv "users.noreply.github.com")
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
expect_empty "コミット文に AI の署名が無い" < <(signatures)

if ((failed)); then echo "結果: NG（公開しない）"; else echo "結果: すべて PASS"; fi
exit "$failed"
