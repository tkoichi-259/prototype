#!/usr/bin/env bash
# 作品を works/<NNN-slug>/renders/<slug>.mp4 に書き出す。音は audio/sound.py で作って重ねる。
#   ./scripts/render.sh <NNN-slug> [--start 秒 --end 秒] [--no-audio] [HyperFrames の追加オプション...]
# 環境変数:
#   HYPERFRAMES_BIN  HyperFrames の実行コマンド（既定: PATH の hyperframes、無ければ npx で固定版）
#   FFMPEG_BIN       既定 ffmpeg
#   PYTHON_BIN       numpy と scipy が入った Python（既定 python3）
#   RENDER_QUALITY   draft / looks / delivery（既定 delivery）
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)

usage() { sed -n '2,3p' "$0" >&2; exit 2; }

name=${1-}
[[ $name =~ ^[0-9]{3}-[a-z0-9-]+$ && -f $root/works/$name/index.html ]] || { echo "作品が無い: '$name'" >&2; usage; }
shift
start=0 end= range=() extra=() audio=1
while (($#)); do
  case $1 in
    --start) [[ $# -ge 2 ]] || usage; start=$2; range+=(--start "$2"); shift 2 ;;
    --end) [[ $# -ge 2 ]] || usage; end=$2; range+=(--end "$2"); shift 2 ;;
    --no-audio) audio=0; shift ;;
    *) extra+=("$1"); shift ;;
  esac
done

if [[ -n ${HYPERFRAMES_BIN-} ]]; then hyperframes=("$HYPERFRAMES_BIN")
elif command -v hyperframes >/dev/null; then hyperframes=(hyperframes)
else hyperframes=(npx --yes hyperframes@0.10.49); fi
ffmpeg=${FFMPEG_BIN:-ffmpeg}
command -v "$ffmpeg" >/dev/null || { echo "FFmpeg が無い: $ffmpeg" >&2; exit 1; }

work=$root/works/$name
output=$work/renders/${name#*-}.mp4
# 一部だけの書き出しで、全編の動画を上書きしない
if ((${#range[@]})); then output=$work/renders/${name#*-}_${start}-${end:-end}.mp4; fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$work/renders"

# 音の用意に失敗するなら、時間のかかる描画の前に止める
if ((audio)) && [[ -f $work/audio/sound.py ]]; then
  PYTHONDONTWRITEBYTECODE=1 "${PYTHON_BIN:-python3}" "$work/audio/sound.py" "$tmp/sound.wav"
fi

# 作品は ../../shared を読むので、リポジトリ全体を 1 つのプロジェクトとして渡す
HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1 "${hyperframes[@]}" render "$root" -c "works/$name/index.html" \
  -o "$tmp/video.mp4" --quality "${RENDER_QUALITY:-delivery}" ${range[@]+"${range[@]}"} ${extra[@]+"${extra[@]}"}

if [[ -f $tmp/sound.wav ]]; then
  # 音が絵より短いときは無音を足す。-shortest だけだと、絵のほうが黙って切り詰められる
  "$ffmpeg" -v error -y -i "$tmp/video.mp4" -ss "$start" -i "$tmp/sound.wav" -map 0:v:0 -map 1:a:0 \
    -c:v copy -af apad -c:a aac -b:a 320k -ar 48000 -shortest -movflags +faststart "$output"
else
  mv "$tmp/video.mp4" "$output"
fi
echo "書き出し: works/$name/renders/${output##*/}"
