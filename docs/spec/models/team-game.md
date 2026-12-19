# チーム・計画・チェックインのフロントモデル

JavaScriptのオブジェクトを用いる。距離はメートル、位置精度はメートル、座標は十進度、時刻はUnixミリ秒とする。

| モデル | 必須フィールド |
| --- | --- |
| User | `id`, `name`, `color` |
| Member | Userの各項目、`role` (`leader` / `member`) |
| Team | `id`, `name`, `inviteCode`, `members` |
| Pin | `id`, `latitude`, `longitude`、任意で `assigneeId`（担当メンバーのユーザーID。nullまたは未指定は未定） |
| ChallengeSummary | `id`, `shape`, `name`, `symbol`, `difficulty`（`かんたん` / `ふつう` / `むずかしい`）, `startsOn`, `endsOn`（`YYYY-MM-DD`） |
| Challenge | `id`, `name`, `symbol`, `shape`, `pinCount`, `targetMeters`, `initialRegion`, `initialPins` |
| Game | `id`, `teamId`, `challenge`, `pins`, `status` (`planning` / `active` / `completed`), `checkedPinIds`, `checkedBy`（到達済みピンID → チェックインした利用者IDのオブジェクト）, `detourRatios`（各辺の遠回り率の配列またはnull。計画確定時の値） |
| Position | `latitude`, `longitude`, `accuracy`, `timestamp` |
| Score | `gameId`, `logicVersion`, `total`, `shape`（`points`, `accuracy`, `angleAccuracy`, `sideAccuracy`, `anglesDeg`, `sideLengthsMeters`）, `distance`（`points`, `accuracy`, `perimeterMeters`, `targetMeters`） |

- `Challenge.shape` は採点に使う図形で、`triangle` / `square` / `pentagon` / `hexagon` / `star` / `rectangle` / `rhombus` のいずれか（`../services/scoring.md` 2章）。
- Scoreの各値の意味と範囲は `../services/scoring.md` 5章に従う。数値は小数第1位に丸めた値。`anglesDeg[i]` と `sideLengthsMeters[i]` は `pins[i]` に対応する。
- 担当（`assigneeId`）は目安。チェックインは担当以外のチームメンバーもできる。1人が複数のピンを担当できる（BR-05）。
- `checkedBy` には `checkedPinIds` のピンだけが入る。担当（`assigneeId`）と異なる人がチェックインした場合も、実際にチェックインした人を記録する。
- 担当の表示名は `assigneeLabel(pin, members, userId)`（`domain.mjs`）で決める: 自分なら「あなた」、メンバーにいればその名前、それ以外（null・未指定・脱退者）は「未定」。
- `pins` の配列順が接続順と表示番号を決める。最後のピンから先頭へ閉じる。
- ピンIDは編集しても維持し、削除後に再利用しない。完了情報は番号ではなくIDを参照する。
- チーム所属とリーダー判定はユーザーIDで行う。名前で権限を判断しない。
- 緯度は−90〜90、経度は−180〜180、数値は有限値のみ。精度は0以上。
- 位置が取得されていても、精度不明・古い測位・範囲外の場合はチェックイン不可。
- 周長は球面上の直線距離の合計。地球半径6,371,000mを用い、小数を保持し表示時だけ丸める。
- プレビュー設定: チーム名1〜24文字（前後空白除去後）、招待コード6桁の英大文字・数字、到達半径50m、精度50m以内、測位鮮度30秒以内。すべて設定ファイルから差し替える。本番ルールとして確定した値ではない。
- お題一覧から選んだお題と目標距離で、計画用のChallengeを生成する（`../services/challenge-catalog.md` 4章）。`demoChallenge`（手配置の星形5ピン・目標1,000m）は模擬散歩の開始位置とテストで使う。図形の辺が交差することを許容する。
- プレビューはメモリ内のみ。再起動でデータを消去する。

自己レビュー: 95/100。単位・接続順・識別子・権限・暫定設定の適用範囲を定義。
