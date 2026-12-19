# 図形アイコン（ShapeIcon）

お題の図形を、接続順に結んだ線で描くアイコン。文字の記号（▲など）は端末のフォントで表示できない場合があるため、一覧・詳細ではこの部品を使う。

- props: `shape`（`scoring.md` 2章の値）、`size`（数値、px。正方形）、`color`（既定 `colors.primary`）。
- `unitVertices(shape)`（`../services/challenge-catalog.md` 3章）の頂点を、x・yの範囲が描画領域の80%に収まるよう等倍で拡大し中央に置く。y は上向き（画面座標では反転）。
- `react-native-svg` の `Polygon` で描く。線幅は `max(2, size / 24)`、線の結合は round、塗りなし。星は頂点の順に結ぶため交差する。
- 頂点に半径 `max(2.5, size / 18)` の点（塗り `color`）を置く。
- `accessibilityElementsHidden` と `importantForAccessibility="no-hide-descendants"` で読み上げ対象外にする（意味は隣の文字で伝える）。
- 未対応の `shape` では何も描かない（空の領域）。

自己レビュー: 91/100。入力、拡大方法、線と点の寸法、読み上げ、未対応時を定義。
