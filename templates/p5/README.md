# __WORK_TITLE__

（どんな映像か。長さ・解像度・fps・音の有無）

## 見どころ

- （ここを見てほしい、という点）

## しくみ

| 場所 | 中身 |
|---|---|
| `src/main.js` | 絵。p5.js のインスタンスモードで、時刻だけで決まる |
| `audio/sound.py` | 音の合成。無音にするならファイルごと消す |

- `p.noLoop()` で p5.js の時計を止め、`renderAt(time)` を外から呼ぶ。`p.draw`・`p.frameCount`・`p.millis()`・`p.deltaTime` は使わない
- `randomSeed` と `noiseSeed` を固定する。コマの中で `p.random()` を使うなら、コマの頭で `randomSeed` を呼び直す
- 文字の形は端末のフォントで変わる。どこでも同じ絵にするなら、フォントのファイルを作品に置いて `@font-face` で読み、`document.fonts.load()` を待ってから描く

## 作り直す

リポジトリの直下で実行する。準備は[トップの README](../../README.md#動画に書き出す)を参照。

```bash
./scripts/render.sh __WORK_NAME__
./scripts/qa.sh __WORK_NAME__
```

## ライセンス

絵と音のコードは MIT License。p5.js v2.4.0 は LGPL-2.1 で、未改変の独立したファイルを読んでいるので、`shared/lib/p5/p5.min.js` を置き換えれば差し替えられる。

- 対応するソースコード: [p5.js-2.4.0.tar.gz](https://github.com/tkoichi-259/prototype/releases/download/p5-v2.4.0-source/p5.js-2.4.0.tar.gz)（[Release](https://github.com/tkoichi-259/prototype/releases/tag/p5-v2.4.0-source)、21,707,538 バイト、SHA-256 `b7a790b7b3dfd382fc7eece2402ba93e1aa6f4624eb7e933547c6c89dc286600`）
- 上流の公式タグ: [processing/p5.js v2.4.0](https://github.com/processing/p5.js/tree/v2.4.0)
- ビルドと差し替えの手順: [shared/lib/p5/README.md](../../shared/lib/p5/README.md#対応するソースコード)
