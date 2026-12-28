# 東京駅、夜を翔ける

冬の乾いた夜、ドローンが行幸通りから東京駅丸の内駅舎へ飛び込み、ビルの谷と線路を抜けて正面へ戻るまでの、カットなし 26 秒の映像（1920×1080・60fps・動画は音あり）。
街の形は国土交通省 Project PLATEAU の実測モデル、駅舎・光・列車・車・並木・音はコードで作っている。写真・動画・音の素材は使っていない。

![全 6 場面の一覧](preview/contact-sheet.jpg)

## 見どころ

| 時刻 | 場面 |
|---|---|
| 0–4.2 秒 | 行幸通りを高さ約 2 m で加速。冬枯れの並木を抜け、闇に浮かぶ駅舎と、白く縁取られた高層棟へ |
| 4.2–9.0 秒 | 機体を右へ 24 度傾け、駅舎の赤煉瓦の壁をなめて南ドームへ |
| 9.0–13.8 秒 | 南ドームを巻きながら、高さ 187 m まで上る |
| 13.8–18.8 秒 | 丸ビルの脇を落ち、駅舎の屋根を越えて線路へ。新幹線・山手線とすれ違う |
| 18.8–23.2 秒 | 北ドームをかすめ、正面の軸へ戻りながら引く |
| 23.2–26 秒 | 駅舎の全景 |

## v3 の主な改善点

- 一律の明るさをやめ、投光器の光だけで駅舎を浮かび上がらせた。1 灯ごとに影を持ち、軒下・コーニスの下・窓の奥・塔の脇は暗く落ちる
- 窓の明かりを 1 枚ずつ変えた。駅舎の 1 階は明るい電球色、2〜3 階は半分ほどが消灯。高層棟は、冷たい白で埋まり屋上が光る棟・ほとんど消えた棟・階や区画ごとに偏る棟に分かれる
- 駅舎を作り直した。壁から奥まった窓、窓台・まぐさ・縦桟、張り出したコーニス、欄干、屋根窓、ガラスの庇。屋根は黒に近い天然スレートで、金属の稜線が光る
- 空はチャコールに薄い雲。地面は乾いた御影石とアスファルトで、横断歩道・車線・縁石・車止めと鎖を置いた
- ライトアップした松、冬枯れの並木、歩く人、バスとタクシーを加えた
- 光のにじみは、強い光源のまわりだけに絞った

## しくみ

| 場所 | 中身 |
|---|---|
| `src/layout.js` | 街の寸法と配置。描画・衝突の検査・音の合成が同じ値を読む |
| `src/flight.js` | 飛行の経路。経由点を 3 次スプラインで結ぶ |
| `src/textures.js` | 煉瓦・花崗岩・金属板・天然スレート・石畳・アスファルトの素材（色・法線・粗さ・くぼみの陰）。起動時に GPU で計算して焼く |
| `src/environment.js` | 物に映り込む夜景の環境光。空・ビルの窓・街灯の明るさを式で描き、粗さごとにぼかす（PMREM） |
| `src/station.js`・`src/station-shader.js` | 駅舎。柱間 1 つぶんの壁を組んで並べ、素材の汚れと、窓の奥の部屋を画素単位で計算する |
| `src/station-lights.js` | 投光器。灯りから見た奥行きを起動時に 1 度だけ焼き、1 灯ずつ影を落とす |
| `src/city.js`・`src/city-shader.js` | PLATEAU のビル群。枠から引っ込んだ窓ごとに、天井照明・ブラインド・机のある部屋を計算し、棟・区画ごとに点き方と光の色（電球色〜冷たい白）を変える |
| `src/ground.js` | 空と乾いた地面、道路の標示。街灯と駅舎からの光を 1 枚の地図に焼き、地面・車・人が同じ値を読む。路面の照りは、反転して描いた街を強くぼかして薄く重ねる |
| `src/scatter.js`・`src/props.js` | 松・植え込み・車止めと鎖・バス・歩く人の配置と形。配置は衝突の検査も読む |
| `src/street.js`・`src/traffic.js` | 冬枯れの並木・街灯・車・客待ちのタクシー |
| `src/railway.js` | 高架・ホーム・列車 |
| `src/main.js`・`src/post.js` | 1 コマを 20 回に分けて描いて平均し、強い光だけのにじみ、階調、青い影と琥珀色の明部、粒状感を付ける |
| `audio/sound.py` | 音。風切り音と新幹線の通過音は、映像と同じ経路の計算から作る |

ブラウザでの再生中は 1 コマ 1 回の描画に減らす。止めると 20 回の平均で描き直す。

## 作り直す

リポジトリの直下で実行する。準備は[トップの README](../../README.md#動画に書き出す)を参照。

```bash
node works/003-tokyo-station-drone/verify.mjs    # 経路が建物・木・列車・車に近づきすぎないかを数値で調べる
./scripts/render.sh 003-tokyo-station-drone
./scripts/qa.sh 003-tokyo-station-drone
```

共有用の軽い動画は、2 回に分けた変換で作る。音は変換せずに写す。

```bash
cd works/003-tokyo-station-drone/renders
v="-c:v libx264 -preset slow -profile:v high -pix_fmt yuv420p -b:v 9000k -maxrate 14000k -bufsize 20000k -aq-mode 3"
ffmpeg -y -i tokyo-station-drone.mp4 $v -pass 1 -an -f null /dev/null
ffmpeg -y -i tokyo-station-drone.mp4 $v -pass 2 -c:a copy -movflags +faststart tokyo-station-drone-share.mp4
```

| 書き出したファイル（`renders/`、Git には入れない） | 仕様 | 大きさ |
|---|---|---|
| `tokyo-station-drone.mp4` | 1920×1080・60fps・26.0 秒・H.264 / AAC | 約 151 MB |
| `tokyo-station-drone-share.mp4` | 同上（H.264 High・yuv420p・平均約 9 Mbps） | 約 30 MB |

街のデータ（`assets/plateau-tokyo-station.bin`、2.9 MB）は同梱しているので、ふだんは作り直さなくてよい。作り直すときだけ、PLATEAU の配信から約 125 MB を取得する。

```bash
cd works/003-tokyo-station-drone
npm install --prefix /tmp/draco draco3d@1.5.7
node tools/fetch-plateau.mjs /tmp/plateau
DRACO_DIR=/tmp/draco node tools/bake-city.mjs /tmp/plateau assets/plateau-tokyo-station.bin
```

## 実際と違えているところ

- 駅舎の位置・平面・棟の高さは PLATEAU に合わせ、窓割り・装飾・照明は自作。間数と細部は実物と一致しない。投光器の位置と向きも、見え方を優先して決めた
- 新幹線の線路を実際より丸の内側へ寄せ、ホームの屋根と架線も自作している。通過の速さ（時速 223 km）も演出
- ビルの窓の明かり・外装・障害灯の位置と、車の台数・道筋は創作
- 南北の線路はまっすぐに延ばしている。1 km より遠いビルは、形も配置も架空

## 出典とライセンス

| 対象 | ライセンス |
|---|---|
| `assets/plateau-tokyo-station.bin` | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja) |
| それ以外（コード） | [MIT License](../../LICENSE) |

国土交通省 Project PLATEAU の 3D 都市モデル（東京都 千代田区・中央区、2025 年度、建築物モデル LOD2、CC BY 4.0）を加工して利用。

- 出典: [Project PLATEAU](https://www.mlit.go.jp/plateau/)、[G空間情報センターの 3D 都市モデル](https://www.geospatial.jp/ckan/dataset/plateau)
- 加えた変更: 東京駅から 1 km 以内の 1,515 棟を切り出し、駅を原点とする座標へ変換。頂点を 5 cm（駅から 440 m より外は 1.5 m）刻みに丸め、駅舎・ホームの屋根などの自作するものを除いた。テクスチャは使わず、夜の明かりを描き足している
- 書き出した動画や静止画にも、この出典の表示が要る。動画には終わりの約 1.5 秒に入れてある
