#!/usr/bin/env bash
# 書き出した MP4 を works.json の値と照合し、音量・黒い場面を調べて、9 枚の一覧画像を作る。
#   ./scripts/qa.sh <NNN-slug>
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
name=${1-}
work=$root/works/$name
mp4=$work/renders/${name#*-}.mp4
[[ -n $name && -f $mp4 ]] || { echo "Usage: $0 <NNN-slug>（先に ./scripts/render.sh で書き出す）" >&2; exit 2; }
ffmpeg=${FFMPEG_BIN:-ffmpeg}
ffprobe=${FFPROBE_BIN:-ffprobe}
failed=0
report() { # 判定 項目 値
  if [[ $1 == ok ]]; then echo "OK   $2: $3"; else echo "NG   $2: $3"; failed=1; fi
}
between() { awk -v v="$1" -v a="$2" -v b="$3" 'BEGIN { exit !(v != "" && v + 0 >= a && v + 0 <= b) }' && echo ok || echo ng; }

read -r want_duration want_fps < <(node -e '
  const w = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).works.find((w) => `${w.id}-${w.slug}` === process.argv[2]);
  if (!w) { console.error("works.json に無い"); process.exit(1); }
  console.log(w.durationSec, w.fps);' "$root/works.json" "$name")
probe() { "$ffprobe" -v error -select_streams v:0 -show_entries "$1" -of csv=p=0 "$mp4" | head -1; }

size=$(probe stream=width,height)
report "$([[ $size == 1920,1080 ]] && echo ok || echo ng)" 解像度 "$size"
fps=$(probe stream=r_frame_rate)
report "$([[ $fps == "$want_fps/1" ]] && echo ok || echo ng)" fps "${fps}（台帳 ${want_fps}）"
duration=$("$ffprobe" -v error -show_entries format=duration -of csv=p=0 "$mp4")
report "$(between "$duration" "$(awk "BEGIN{print $want_duration-0.1}")" "$(awk "BEGIN{print $want_duration+0.1}")")" 長さ "$duration 秒（台帳 ${want_duration}）"

if [[ -n $("$ffprobe" -v error -select_streams a -show_entries stream=index -of csv=p=0 "$mp4") ]]; then
  log=$("$ffmpeg" -hide_banner -nostats -i "$mp4" -vn -af ebur128=peak=true:framelog=quiet -f null - 2>&1)
  lufs=$(awk '$1 == "I:" { v = $2 } END { print v }' <<<"$log")
  peak=$(awk '$1 == "Peak:" { v = $2 } END { print v }' <<<"$log")
  report "$(between "$lufs" -17 -15)" 音量 "$lufs LUFS（目標 -16 ±1）"
  report "$(between "$peak" -99 -1)" 音の山 "$peak dBTP（上限 -1）"
elif [[ -f $work/audio/sound.py ]]; then
  report ng 音声 "入っていない（audio/sound.py があるのに、音なしで書き出している）"
else
  echo "--   音声なし"
fi

# 暗転は演出のこともあるので、合否にせず見せるだけにする
black=$("$ffmpeg" -hide_banner -nostats -i "$mp4" -an -vf blackdetect=d=0.05:pix_th=0.05 -f null - 2>&1 | grep -o 'black_start.*' || true)
echo "--   黒い場面: ${black:-なし}"

sheet=$work/renders/contact-sheet.jpg
"$ffmpeg" -v error -y -i "$mp4" -vf "fps=9/$duration:round=up:start_time=0,scale=640:-2,tile=3x3:padding=8:margin=8:color=white" -frames:v 1 -q:v 3 "$sheet"
echo "--   一覧画像: works/$name/renders/contact-sheet.jpg（目で見て確かめる）"
exit "$failed"
