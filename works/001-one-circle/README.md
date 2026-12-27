# ひとつの円

ひとつの円が、カットなしで別のものへ変わり続ける 23.4 秒のループ映像（1920×1080・60fps・動画は音あり）。

![6 場面の一覧](preview/contact-sheet.jpg)

## 見どころ

- 落ちた円が床を塗り、残った白が円として閉じる。床の線を「曲率 0 の円」とみなし、曲率を上げていくだけでつながる
- 升目 → 縞 → 同心円は、1 本の式（直線の束を、同じ点を通る円の束へ曲げる）で切れ目なく変わる
- 最後のコマと最初のコマがつながる。音も全編を輪として扱い、余韻が先頭へ回り込む
- 1 コマはサブフレーム 32 枚を線形光で平均したもの

## しくみ

| 場所 | 中身 |
|---|---|
| `src/timeline.json` | 映像と音の唯一の時刻表（1 拍 = 0.6 秒 = 36 コマ） |
| `src/scene.js` | 全コマの形。時刻だけで決まる |
| `src/main.js` | サブフレームの平均と、縞・同心円のシェーダー |
| `src/events.mjs` | 映像と同じ式から、音のための時刻と左右の位置を出す |
| `audio/sound.py` | 音の合成 |
| `verify.py` | 書き出した動画の継ぎ目・ちらつき・音ずれを数値で調べる |

## 作り直す

リポジトリの直下で実行する。準備は[トップの README](../../README.md#動画に書き出す)を参照。

```bash
./scripts/render.sh 001-one-circle
./scripts/qa.sh 001-one-circle
python3 works/001-one-circle/verify.py works/001-one-circle/renders/one-circle.mp4 works/001-one-circle/src/timeline.json
```

音だけ作るときは `python3 works/001-one-circle/audio/sound.py out.wav`。時刻表を変えると、映像と音の両方に反映される。
