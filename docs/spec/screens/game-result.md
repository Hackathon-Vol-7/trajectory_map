# 結果

全ピン到達後に、完成した図形と採点結果を確認する画面。採点は `repository.getScore(gameId)`（`../repositories/team-game.md`）から取得する。プレビューではモックRepositoryが端末内で採点する。

## 表示条件と遷移

- 表示元: CheckInMapの「結果を見る →」。押下時に `onComplete(game)` を実行し、成功（例外なし）のときだけ本画面へ遷移する。失敗時はCheckInMapに留まり、エラーを表示する。
- 自動の `onComplete` 呼び出し（completed検知時の1回）では遷移しない。
- 受け取るデータ: `game`（status=`completed`）、`team`、`user`（自分）、`repository`、任意の `walkedPath`（座標の配列。模擬散歩の歩行済み経路）、任意の `teammateTrails`（模擬メンバーの `{ id, name, color, trail }` の配列。`color` は色名）。
- 戻る（ヘッダーの戻る、Androidの戻る、下部ボタン）はすべてチームルームへ遷移する。

## 採点の取得

- 採点は `repository.getScore(game.id, { trails })` で取得する。`trails` は `walkedPath` と各 `teammateTrails[].trail` のうち2点以上のもの（自分 → メンバーの順）。1本もなければ2つ目の引数を省略する（実位置情報では辺のなぞり度を出さない）。
- 画面表示時に1回だけ呼ぶ。ポーリング・タイマー・GPS購読は持たない。
- 取得中・失敗・成功の3状態を持つ。失敗時は「採点を再取得」で同じ呼び出しを1回やり直す。自動リトライはしない。
- 画面離脱後に届いた応答は反映しない。

## レイアウト

`MapLayout` を使う。

- ヘッダー: タイトル「結果」、左に戻る、右は空。
- 「現在地を表示」ボタンは表示しない（`MapLayout` は `onLocate` 未指定時にこのボタンを描画しない）。
- 地図（`GameMap`、編集不可）: `pins` と接続線、全ピンを到達済み表示。選択ピンなし、現在地なし。`walkedPath` があれば歩行済み経路として重ねる。`teammateTrails` のうち `trail` が2点以上のものを `GameMap` の `teammates`（`color` は `trailColors[色名]`、`position` は null）として渡し、メンバーの色で軌跡を描く。現在地マーカーは描かない。初期表示はお題の `initialRegion`。
- 下部パネル（上から順）:
  1. 行: 左に見出し `{symbol} {お題名} 完成！`（`textStyles.heading`）、右に `{到達数} / {ピン数}`（`textStyles.purple`）。
  2. 本文 `チーム {チーム名}`（`textStyles.body`）。
  3. 採点カード（角丸16、背景 `colors.background`、左右16・上下12の余白）。状態ごとに次を表示する。
     - 取得中: `ActivityIndicator`（`colors.primary`）と本文「採点しています…」を横並び。
     - 失敗: `Message` にErrorのmessage、その下にghostボタン「採点を再取得」。
     - 成功:
       - 1行目: 左に本文「合計」、右に `{total}`（40px、800、`colors.primary`）と `/ 100 点`（`textStyles.body`）を下揃えで横並び。
       - 以降は内訳行（左にラベル `textStyles.body`、右に値 `textStyles.label`、行の最小高さ32）。子項目はラベルの先頭を16字下げる。
         1. 「形」: `{shape.points} / {scoringConfig.shapeMaxPoints} 点`
         2. 子「角度の正確さ」: `{shape.angleAccuracy}%`
         3. 子「辺の正確さ」: `{shape.sideAccuracy}%`
         3a. 子「辺のなぞり度」: `{shape.traceAccuracy}%`。`shape.traceAccuracy` が null のときは表示しない。
         4. 「距離」: `{distance.points} / {scoringConfig.distanceMaxPoints} 点`
         5. 子「到達地点の周長」: `formatKm(distance.perimeterMeters)`
         6. 子「目標距離」: `formatKm(distance.targetMeters)`
     - 数値は応答の値をそのまま表示する（小数第1位まで。整数でも `.0` を付けない既定の数値表示）。
  4. 「チェックインした人」区画: 見出し「チェックインした人」（`textStyles.label`）の下に、`pins` の順に1ピン1行。行は左から `PinBadge`（`../components/pin-badge.md`、サイズ24、到達済み表示）、`Avatar`（サイズ20、その人の色）、表示名（`textStyles.label`）を間隔8で並べる。表示名は `checkedBy[pin.id]` が自分なら「あなた」、チームのメンバーならその名前、どちらでもなければ「不明」（このときAvatarは出さない）。行の `accessibilityLabel` は「ピンN {表示名}」。
  5. 「歩いた距離」の行（左にラベル、右に `formatKm(pathMeters(walkedPath))`）。`walkedPath` が2点以上のときだけ表示。
  6. 主ボタン「チームルームに戻る」。

## ロジック

- `pathMeters(points)`（`domain.mjs`）: 隣接点間の `distanceMeters` の合計。閉じない。2点未満または不正座標を含む場合は0。

自己レビュー: 92/100。遷移条件、採点の取得と3状態、表示項目の順序・書式、戻り先を定義。
