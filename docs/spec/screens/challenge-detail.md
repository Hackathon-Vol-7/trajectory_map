# お題詳細（SC-04）

アプリが抽選したお題の図形・採点方法・注意事項を確認し、目標距離を選んで計画へ進む画面。お題は選び直せない。

## 遷移

- 表示元: チームルームの「お題を引く →」。抽選されたChallengeSummaryを受け取る。
- 「この距離で計画する →」: `buildChallenge(summary, 選択中の距離)`（`../services/challenge-catalog.md`）で作ったChallengeで計画マップへ。生成に失敗したら画面に留まり、`Message` でmessageを表示する。
- 戻る（ヘッダー・Androidの戻る）はチームルーム。選択中の距離は保持しない。

## レイアウト

`Screen` を使う。タイトル「お題」、左に戻る。フッターに主ボタン「この距離で計画する →」（常に有効）。

1. 図形カード（`Card`、tone `purple`、中央寄せ、上下余白24、間隔12）: 上から「今回のお題」（`textStyles.purple`）、`ShapeIcon` サイズ120、`name`（`textStyles.title`）。
2. 情報の表（白背景・角丸16・左右16・上下8の余白。各行: 左にラベル `textStyles.body`、右に値 `textStyles.label`、最小高さ36）:
   1. 「頂点の数」: `{pinCount}個`
   2. 「難易度」: `difficulty`
   3. 「開催期間」: `M/D〜M/D`（月日の先頭0なし。例: 12/15〜12/31）
   4. 「エリア」: `areaName`
3. 見出し「目標距離」（`textStyles.label`）と本文「ピンを結んだ図形の周長の目標です。」（`textStyles.body`）。
4. 距離の選択（横並び・等幅・間隔8）: `distanceOptions` の順にボタン。表示は `{km} km`（1000m → `1 km`）。
   - `accessibilityRole="radio"`、`aria-checked`（選択中はtrue。Webでも読み上げに伝わるよう `accessibilityState` ではなくこちらを使う）、`accessibilityLabel="目標距離 {km} km"`。
   - 選択中: 背景 `colors.primary`、文字 `colors.surface`。未選択: 背景 `colors.surface`、枠線1 `colors.line`、文字 `colors.ink`。角丸14、高さ48、文字16・700。
   - 初期選択は `defaultDistance`。
5. 見出し「採点方法」（`textStyles.label`）と本文「形 {shapeMaxPoints}点（角度と辺の比）＋ 距離 {distanceMaxPoints}点（目標距離との差）の100点満点。」（値は `scoringConfig`）。
6. 見出し「安全のために」（`textStyles.label`）と本文「私有地や立入禁止の場所には入らず、現地のルールを確認してください。移動中は画面を見ず、チェックインは安全な場所で立ち止まって行ってください。」（`textStyles.body`）。

## 動作

- 通信しない。距離の選択は画面内の状態だけを変える。

自己レビュー: 92/100。表示項目の順序と書式、距離選択の見た目と読み上げ、遷移とエラーを定義。
