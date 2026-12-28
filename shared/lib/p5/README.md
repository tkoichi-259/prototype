# p5.js v2.4.0

| ファイル | 中身 | バイト数 | SHA-256 |
|---|---|---|---|
| `p5.min.js` | 本体。配布物のまま | 1,066,050 | `52f7ebada940f4dfdaf5aef0026e42ed15681d5c41d4f2cb819ba38b119fd9f2` |
| `LICENSE` | LGPL-2.1 の原文（配布元の `license.txt`） | 24,480 | `eb2f25f8f165d5f20682c1ce7e99ce69144ecfd80fbed8c17dfd327ecd8b6cb6` |
| `p5-offline.js` | このリポジトリで書いた補助（MIT）。本体より先に読む | — | — |

- 本体の配布元: <https://github.com/processing/p5.js/releases/download/v2.4.0/p5.min.js>
- ライセンスの配布元: <https://raw.githubusercontent.com/processing/p5.js/v2.4.0/license.txt>

## 対応するソースコード

`p5.min.js` は圧縮済みなので、LGPL-2.1 の第 4 条に従い、元になった完全なソースコードをこのリポジトリの Release でも配っている。

| | |
|---|---|
| ダウンロード | <https://github.com/tkoichi-259/prototype/releases/download/p5-v2.4.0-source/p5.js-2.4.0.tar.gz> |
| Release のページ | <https://github.com/tkoichi-259/prototype/releases/tag/p5-v2.4.0-source> |
| バイト数 | 21,707,538 |
| SHA-256 | `b7a790b7b3dfd382fc7eece2402ba93e1aa6f4624eb7e933547c6c89dc286600` |
| 中身 | 上流の v2.4.0 タグのアーカイブそのまま。`src/`・`package.json`・`package-lock.json`・`rolldown.config.js`・`license.txt` などの一式 |
| 上流の公式タグ | <https://github.com/processing/p5.js/tree/v2.4.0>（[同じアーカイブ](https://github.com/processing/p5.js/archive/refs/tags/v2.4.0.tar.gz)） |

ビルドには Node.js 22 以上を使う。

```bash
tar xzf p5.js-2.4.0.tar.gz && cd p5.js-2.4.0
npm ci --ignore-scripts
npm run build        # lib/p5.min.js ができる
```

先頭のコメントにビルドした日付が入るため、SHA-256 は上の表と一致しない。Node.js 22 で試したところ、日付の行を除いた中身は同梱の `p5.min.js` と一致した。

改造した p5.js を使うときは、手元に取ったこのリポジトリの `shared/lib/p5/p5.min.js` を、作ったファイルで置き換える。ページはこのファイルを独立した script として読むだけなので、作品のコードを作り直す必要はない。

## 守ること

- `p5.min.js` を書き換えない。圧縮し直しや、作品のコードとの結合もしない。LGPL-2.1 では、使う人が p5.js だけを差し替えられる状態を保つ必要がある
- `<script src="…/shared/lib/p5/p5.min.js">` で独立したファイルとして読む
- 版を上げるときは、この表と `p5-offline.js` の版番号を直し、p5.js を使う全作品を同じ時刻で描いて前と比べる

確かめ方:

```bash
shasum -a 256 shared/lib/p5/p5.min.js shared/lib/p5/LICENSE
```

## `p5-offline.js` が要る理由

p5.js v2.4.0 は読み込まれた時点で、エラー文の翻訳を同じ階層の `<言語>.json` と jsDelivr へ取りに行く。前者は 404 に、後者は外部との通信になる。
p5.js が見る `localStorage` の控えに空の翻訳を先に置くと、本体を変えずに止められる。

- 読み書きするのは `<言語>-2.4.0`（例: `ja-2.4.0`）の 1 項目だけ。`localStorage` は同じオリジンのページで共有されるので、同じホストに置いた p5.js v2.4.0 のほかのページにも効く
- 控えが無ければ空の翻訳 `{}` を書く。それ以後、そのオリジンの p5.js v2.4.0 は翻訳を取りに行かず、エラー文は英語になる
- 正常な翻訳（JSON のオブジェクト）がすでにあれば、そのまま残す
- JSON として読めない値や、配列・`null`・数値などは `{}` に置き換える。p5.js は控えを検証せずに読むため、壊れた値があると初期化が終わらない
- 元に戻すには、ブラウザの開発者ツールでこの項目を消す
