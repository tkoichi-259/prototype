// p5.min.js より前に読む。p5.js v2.4.0 は読み込まれた瞬間に、エラー文の翻訳を ./<言語>.json と
// cdn.jsdelivr.net へ取りに行く（404 と外部通信になる）。p5.js 自身が見る localStorage の控えに
// 空の翻訳を置くと、本体を書き換えずに通信だけが止まる。エラー文は英語のまま出る
try {
  const key = `${navigator.language}-2.4.0`;
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(key));
  } catch {
    // 壊れた JSON。p5.js は控えを検証せずに読み、失敗すると初期化が終わらないので、下で置き換える
  }
  // 同じオリジンのほかのページが置いた正常な翻訳は残す
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) localStorage.setItem(key, "{}");
} catch {
  // localStorage を禁じた環境では止められない。そのときも描画には影響しない
}
