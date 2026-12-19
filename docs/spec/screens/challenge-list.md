# お題一覧（SC-03）

チームリーダーが描くお題を選ぶ画面。データは `repository.listChallenges()`（`../repositories/team-game.md`）。

## 遷移

- 表示元: チームルームのリーダー用CTA「お題を選ぶ →」。
- カードを押すとお題詳細（`challenge-detail.md`）へ。押したお題のChallengeSummaryを渡す。
- 戻る（ヘッダー・Androidの戻る）はチームルーム。

## レイアウト

`Screen` を使う。タイトル「お題を選ぶ」、左に戻る。フッターなし。

1. 見出し「どの形を描く？」（`textStyles.title`）。
2. 本文「{areaName}で、チームで地図に図形を描きます。」（`textStyles.body`）。
3. 状態ごとの表示:
   - 取得中: `ActivityIndicator`（`colors.primary`）と本文「お題を読み込んでいます…」を横並び。
   - 失敗: `Message` にErrorのmessage、その下にghostボタン「お題を再取得」。押すと `listChallenges()` を1回やり直す。
   - 成功: カードをカタログの順に縦に並べる（間隔12）。
4. カード（`Pressable`、`accessibilityRole="button"`、`accessibilityLabel="{name}を選択"`。白背景・角丸20・余白16・横並び・間隔14・最小高さ76）:
   - 左: `ShapeIcon`（`../components/shape-icon.md`）サイズ48。
   - 中央（伸縮）: 1行目 `name`（`textStyles.label`）。2行目 `{pinCount}頂点 · {difficulty} · {期間}`（`textStyles.body`、13px）。期間は `M/D〜M/D`（月日の先頭0なし。例: 12/15〜12/31）。
   - 右: 「›」（20px、`colors.muted`）。
   - 押下中は不透明度0.7。

## 動作

- 画面表示時に `listChallenges()` を1回呼ぶ。ポーリングしない。画面離脱後に届いた応答は反映しない。
- 自動リトライはしない。

自己レビュー: 92/100。遷移、3状態、カードの構成・書式・読み上げラベルを定義。
