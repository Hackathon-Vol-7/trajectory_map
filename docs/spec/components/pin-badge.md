# ピン番号の丸（PinBadge）

地図上のピンと同じ見た目で、一覧の行にピン番号を表示する部品。地図のマーカーと一覧を見比べやすくする。

- props: `number`（1始まりの表示番号）、`checked`（既定 false）、`size`（既定 24）。
- 円（直径 `size`）。背景は未到達 `colors.primary`、到達済み `colors.success`。中央に文字（白、太さ800、`size` が28以上なら15px、それ未満は12px）。文字は未到達なら番号、到達済みなら「✓」。
- 読み上げはしない（`aria-hidden`）。行側の `accessibilityLabel` でピン番号を伝える。
- 使用箇所: 計画の「地点を編集」行（`../screens/planning-map.md`）、計画確認パネルの担当一覧（`plan-confirmation-sheet.md`）、チェックインの地点一覧（`../screens/checkin-map.md`、サイズ32）、結果の「チェックインした人」（`../screens/game-result.md`）。

自己レビュー: 93/100。色・文字・寸法・読み上げ・使用箇所を固定し、地図マーカーと同じ配色を再利用する。
