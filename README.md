# prototype

写真も動画素材も使わず、コードだけで描いた短い映像の作品集。
映像はすべて時刻だけから決まる関数で、同じ時刻なら何度描いても同じ絵になる。ブラウザでの再生と、1080p の動画の書き出しは、同じコードで動く。

**[ギャラリーを開く](https://tkoichi-259.github.io/prototype/)**

## 作品

<!-- WORKS:START -->
|  | 作品 | 長さ | 技術 | 日付 | 状態 |
| --- | --- | --- | --- | --- | --- |
| <a href="works/003-tokyo-station-drone/"><img src="works/003-tokyo-station-drone/preview/poster.jpg" width="240" alt=""></a> | **[東京駅、夜を翔ける](works/003-tokyo-station-drone/)**<br>冬の乾いた夜の丸の内を、カットなしで翔け抜ける 26 秒の夜間飛行 | 26 秒 | Three.js / GLSL | 2026-12-28 | 公開 |
| <a href="works/002-cedar-pollen/"><img src="works/002-cedar-pollen/preview/poster.jpg" width="240" alt=""></a> | **[スギ花粉の飛散](works/002-cedar-pollen/)**<br>枝先から零れた花粉が、山を越えて光の輪を作るまで | 40 秒 | Three.js / GLSL | 2026-12-27 | 公開 |
| <a href="works/001-one-circle/"><img src="works/001-one-circle/preview/poster.jpg" width="240" alt=""></a> | **[ひとつの円](works/001-one-circle/)**<br>カットなしで変わり続け、最初の円に戻るループ | 23.4 秒 | Canvas 2D / WebGL 2 | 2026-12-23 | 公開 |
<!-- WORKS:END -->

この表は [works.json](works.json) から自動で作っている。手で書き換えない。

## Benchmarks

作品とは別に、手元で測った比較の記録を [benchmarks/](benchmarks/README.md) に置いている。見送った候補や途中で打ち切ったものも、理由と一緒に残す。

- **[32 GB の Mac で動かすローカル LLM](benchmarks/llm-local-32gb-mac/README.md)**（10 件、2026-11-27〜2026-12-27）: 日本語のメッセージから ToDo を拾う用途で、モデルの精度・速さ・メモリを比べた

## 手元で見る

ビルドは要らない。リポジトリの直下でサーバーを立てて <http://localhost:8000/> を開く（ファイルを直接開くとモジュールを読み込めない）。

```bash
python3 -m http.server 8000
```

- WebGL 2 に対応したブラウザが要る
- 作品ページは無音。音は動画の書き出しで付く
- 再生中は端末の速さに合わせて重ねる枚数と解像度を変え、止めると動画と同じ品質で描き直す（遅い端末では、待たせない範囲の品質にする）
- 操作: クリックかスペースで一時停止、左右キーで 1 秒移動。`?t=9.5` を付けると、その時刻の静止画で開く

## 動画に書き出す

[HyperFrames](https://www.npmjs.com/package/hyperframes) 0.10.49 と FFmpeg、Node.js 22 以上、音に Python 3 を使う。

```bash
pip install -r shared/audio/requirements.txt
./scripts/render.sh 001-one-circle              # works/001-one-circle/renders/one-circle.mp4
./scripts/render.sh 002-cedar-pollen --start 9 --end 11   # 一部だけ（cedar-pollen_9-11.mp4）
./scripts/qa.sh 001-one-circle                  # 解像度・fps・長さ・音量・黒い場面・一覧画像
```

HyperFrames・FFmpeg・Python の場所は環境変数で指定できる。

| 変数 | 既定 |
|---|---|
| `HYPERFRAMES_BIN` | PATH の `hyperframes`。無ければ `npx` で 0.10.49 を使う |
| `FFMPEG_BIN` / `FFPROBE_BIN` | `ffmpeg` / `ffprobe` |
| `PYTHON_BIN` | `python3`（numpy と scipy が要る） |
| `RENDER_QUALITY` | `delivery` |

書き出した動画と音は git に入れない。

## 作品を足す

```bash
./scripts/new-work.sh night-rain --template three-video --title "夜の雨"
```

次の番号のフォルダが `works/` にでき、`works.json` と上の表に「制作中」として載る。制作中の作品はギャラリーに出ない（`?drafts=1` を付けると見える）。
作り方の決まりと公開前の確認は [docs/creating-a-work.md](docs/creating-a-work.md) にある。

## 構成

| 場所 | 中身 |
|---|---|
| `works/NNN-slug/` | 作品。1 つのフォルダで完結し、共通部品だけ `shared/` から読む |
| `shared/core/` | 時刻の制御と再生 UI、イージング、種から作る乱数、ギャラリー |
| `shared/shaders/` | GLSL の部品（ノイズ、色の変換） |
| `shared/audio/` | 音を合成する Python の部品 |
| `shared/styles/` | ギャラリーと作品ページの CSS |
| `shared/lib/three/` | Three.js 0.187.0 |
| `shared/lib/p5/` | p5.js 2.4.0（未改変。[読み込み方の決まり](shared/lib/p5/README.md)） |
| `benchmarks/` | 比較の記録。`benchmarks.json` がテーマの台帳で、ギャラリーの Benchmarks もここから作る |
| `templates/` | 新しい作品の雛形（`three-video`・`canvas-motion`・`p5`） |
| `scripts/` | 作品の追加、一覧の更新、書き出し、動画の検査、公開前の検査 |

## ライセンス

[MIT License](LICENSE)。同梱の Three.js も MIT License（[shared/lib/three/LICENSE](shared/lib/three/LICENSE)）。

p5.js 2.4.0 は LGPL-2.1（[shared/lib/p5/LICENSE](shared/lib/p5/LICENSE)）。配布物を変えずに独立したファイルとして読み込み、作品のコードとは結合していないので、`shared/lib/p5/p5.min.js` を置き換えれば別の版や改造した版に差し替えられる。
対応する完全なソースコードは、このリポジトリの [Release](https://github.com/tkoichi-259/prototype/releases/tag/p5-v2.4.0-source) で配っている（[p5.js-2.4.0.tar.gz](https://github.com/tkoichi-259/prototype/releases/download/p5-v2.4.0-source/p5.js-2.4.0.tar.gz)、21,707,538 バイト、SHA-256 `b7a790b7b3dfd382fc7eece2402ba93e1aa6f4624eb7e933547c6c89dc286600`）。上流の公式タグは [processing/p5.js v2.4.0](https://github.com/processing/p5.js/tree/v2.4.0)。ビルドと差し替えの手順は [shared/lib/p5/README.md](shared/lib/p5/README.md#対応するソースコード)にある。

例外として、`works/003-tokyo-station-drone/assets/` の街のデータは CC BY 4.0。国土交通省 Project PLATEAU の 3D 都市モデル（東京都千代田区・中央区）を加工したもので、出典と変更点は[作品の README](works/003-tokyo-station-drone/README.md#出典とライセンス)に書いている。
