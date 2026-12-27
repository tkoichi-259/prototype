# __WORK_TITLE__

（どんな映像か。長さ・解像度・fps・音の有無）

## 見どころ

- （ここを見てほしい、という点）

## しくみ

| 場所 | 中身 |
|---|---|
| `src/main.js` | 絵。時刻だけで決まる |
| `audio/sound.py` | 音の合成。無音にするならファイルごと消す |

## 作り直す

リポジトリの直下で実行する。準備は[トップの README](../../README.md#動画に書き出す)を参照。

```bash
./scripts/render.sh __WORK_NAME__
./scripts/qa.sh __WORK_NAME__
```
