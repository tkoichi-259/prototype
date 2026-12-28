# 作品の作り方

## 流れ

1. 雛形から作る。番号は自動で付く。`--template` は `canvas-motion`・`three-video`・`p5` から選ぶ

   ```bash
   ./scripts/new-work.sh my-sketch --template p5 --title "作品名"
   ```

2. `src/main.js` を書き換えながら、ローカルサーバーで見る。`?t=秒` で同じ時刻の静止画を繰り返し見られる
3. 長さや fps を変えるときは、`index.html` の `data-duration`・`data-fps`、`src/main.js` の値、`works.json` を揃える（`index.html` と `works.json` の食い違いは検査で止まる）
4. `./scripts/render.sh <NNN-slug>` で書き出し、`./scripts/qa.sh <NNN-slug>` を通して一覧画像を目で見る
5. `preview/` の画像を差し替える。次は `works/004-my-sketch` の 3 秒目を使う例

   ```bash
   W=works/004-my-sketch
   ffmpeg -ss 3 -i $W/renders/my-sketch.mp4 -frames:v 1 -vf scale=1280:-2 -q:v 3 -map_metadata -1 $W/preview/poster.jpg
   ```

6. `works.json` の説明・タグを書き、`status` を `published` にして `node scripts/build-catalog.mjs` を実行する
7. 下の「公開前の確認」を済ませてコミットする

## 名前

- フォルダは `NNN-slug`。`NNN` は 3 桁の通し番号で、欠番が出ても詰めない。`slug` は小文字英数字とハイフン
- 公開した後は番号も slug も変えない。URL が切れる
- 作品のフォルダに置くもの: `README.md`・`index.html`・`src/`・`audio/sound.py`（音がある場合）・`preview/poster.jpg`・`renders/.gitkeep`

## 絵は時刻だけから決める

書き出しは複数のブラウザで手分けして、順番どおりとは限らない時刻を描く。前のコマに頼ると、継ぎ目で絵が飛ぶ。

- 描画関数は `render(time, quality)` の形にし、`time` 以外の状態を持ち越さない。「前の位置に速度を足す」ではなく「時刻から位置を求める」
- `Math.random()`・`Date.now()`・`performance.now()` を使わない。乱数は `shared/core/random.js` の `mulberry32(種)` で準備中に作っておく
- 動きのぶれは、同じコマの中で時刻を少しずつずらして描き、線形光で平均する（`shared/shaders/color.js`）
- 重い準備は `create()` の中で済ませる。書き出しは準備が終わるまで待つ

`shared/core/player.js` の `mountWork` が、次の 2 つの動きを受け持つ。

| 場面 | 時刻を決めるもの | 品質 |
|---|---|---|
| ブラウザ | 自前の時計とシークバー | `qualities` から端末に合う段を選ぶ。止めると最後の段 |
| 書き出し | HyperFrames が送る `hf-seek` イベント（`event.detail.time`） | 必ず最後の段 |

`hf-seek` を 1 度でも受けると、時計と UI は消える。`?render=1` を付けると最初から消えた状態で開く。
`qualities` は軽い順に並べ、`cost` に描画時間の比を書く。最後の段が作品の完成品質になる。

## 共通部品を直すとき

`shared/` を変えると、公開済みの作品の絵も変わりうる。既存の関数の計算は変えず、別の動きが要るなら関数を足す。直したら、全作品を同じ時刻で開いて前と比べる。
Three.js や p5.js を上げるときも同じ。

`shared/lib/p5/p5.min.js` は LGPL-2.1 なので、書き換えも作品のコードとの結合もせず、独立したファイルとして読む（[決まり](../shared/lib/p5/README.md)）。

## 公開前の確認

- [ ] `./scripts/check-public.sh` がすべて PASS（コミット後に実行する。履歴も調べるため）
- [ ] ギャラリーと作品ページを開き、コンソールのエラーと読み込めないファイルが無い
- [ ] PC の幅とスマートフォンの幅で見た
- [ ] 作品の README の手順だけで、動画を作り直せる
- [ ] 使った素材・ライブラリのライセンスを確かめ、要るものは表記した

検査で個人情報や秘密が見つかったら、直したファイルを上からコミットするだけでは消えない。push の前なら履歴を作り直し、push した後の秘密は無効にして作り直す。
