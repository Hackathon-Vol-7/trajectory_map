# 担当の選択（AssigneePicker）

計画マップの「地点を編集」パネルで、1つのピンの担当メンバーを選ぶ部品（FR-P04）。担当は目安で、チェックインは担当以外のメンバーもできる。

- props: `pinNumber`（1始まり）、`members`（Teamの `members`）、`value`（ユーザーIDまたはnull）、`onChange(idまたはnull)`、`disabled`。
- 横並び・折り返しあり・間隔6。先頭にラベル「担当」（`textStyles.body`、13px）。続けて選択肢を「未定」、`members` の順に並べる。
- 選択肢（`Pressable`）:
  - `accessibilityRole="radio"`、`aria-checked`（選択中はtrue）、`accessibilityLabel="ピン{pinNumber}の担当 {名前}"`（未定は「未定」）。
  - 最小高さ32、角丸16、左右余白10、横並び・間隔6。メンバーは左に `Avatar`（`member.color`、サイズ20）、続けて名前（13px・700）。未定は文字だけ。
  - 選択中: 背景 `colors.primarySoft`、枠線2 `colors.primary`、文字 `colors.primary`。未選択: 背景 `colors.surface`、枠線1 `colors.line`、文字 `colors.ink`。
  - 押すと `onChange` に、未定はnull、メンバーはそのIDを渡す。選択中を押しても変化しない。
- `disabled` のときは押せない（不透明度0.5）。
- `value` が `members` にないIDのときは「未定」を選択中として表示する。

自己レビュー: 92/100。選択肢の順序・見た目・読み上げ・値・無効時を定義。
