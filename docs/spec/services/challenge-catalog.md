# お題カタログと初期図形の生成

プレビュー（モック）で抽選するお題の候補と、抽選されたお題・目標距離から計画用のChallengeを作る処理を定義する。実装は `mobile/src/challenges.mjs`（純粋関数）と `mobile/src/config.mjs`（データ）。

## 1. カタログ（`challengeCatalog`）

ChallengeSummaryの配列。`drawChallenge`（`../repositories/team-game.md`）の抽選候補で、順番は抽選の添字に使う。

| id | shape | name | symbol | difficulty |
| --- | --- | --- | --- | --- |
| `ch-triangle` | `triangle` | 三角形を描こう | ▲ | かんたん |
| `ch-square` | `square` | 四角形を描こう | ■ | かんたん |
| `ch-rectangle` | `rectangle` | 長方形を描こう | ▬ | ふつう |
| `ch-rhombus` | `rhombus` | ひし形を描こう | ◆ | ふつう |
| `ch-pentagon` | `pentagon` | 五角形を描こう | ⬟ | ふつう |
| `ch-hexagon` | `hexagon` | 六角形を描こう | ⬢ | むずかしい |
| `ch-star` | `star` | 星を描こう | ★ | むずかしい |

- 全お題共通: `startsOn: '2026-12-15'`、`endsOn: '2026-12-31'`（ISO日付文字列。期間による参加制限はまだ行わない）。
- 頂点数（`pinCount`）はカタログに持たず、`shapeSpecs[shape].angles.length`（`mobile/src/scoring.mjs`）から求める。
- `shape` はすべて `scoring.md` 2章の値。ハートはカタログに含めない。

## 2. 共通設定（`challengeConfig`）

| 項目 | 値 | 用途 |
| --- | --- | --- |
| `areaName` | `代々木公園` | 詳細・上部プレビュー表示のエリア名 |
| `center` | 緯度35.6735、経度139.6935 | 初期図形の中心 |
| `distanceOptions` | `[1000, 2000, 3000]`（m） | 詳細画面の目標距離の選択肢 |
| `defaultDistance` | `1000` | 詳細画面の初期選択 |
| `regionPadding` | `1.6` | 初期表示範囲を図形の外接矩形の何倍にするか |
| `minRegionDelta` | `0.004` | 初期表示範囲の最小の緯度・経度幅（度） |

## 3. 単位図形（`unitVertices(shape)`）

平面座標（x: 東、y: 北、単位は任意）で、ピン1から接続順に並べた頂点。採点（`scoring.md`）の理想の内角・辺の比と一致させる。

| shape | 頂点（接続順） |
| --- | --- |
| `triangle`・`pentagon`・`hexagon` | 正n角形。頂点kは角度 90° − 360°×k/n の単位円上（ピン1が真上、時計回り） |
| `square` | (−1, 1), (1, 1), (1, −1), (−1, −1) |
| `rectangle` | (−2, 1), (2, 1), (2, −1), (−2, −1)（辺の比 2:1:2:1） |
| `rhombus` | (−0.75, −√3/4), (0.25, −√3/4), (0.75, √3/4), (−0.25, √3/4)（内角 60, 120, 60, 120） |
| `star` | 正五角形の頂点 P0〜P4（pentagonと同じ）を P0, P2, P4, P1, P3 の順 |

## 4. 計画用Challengeの生成（`buildChallenge(summary, targetMeters, config = challengeConfig)`）

1. `targetMeters` が `distanceOptions` に含まれない場合は Error「目標距離を選び直してください。」。`summary.shape` が `shapeSpecs` にない場合は Error「このお題は採点に対応していません。」。
2. 単位図形の閉じた周長 `L`（各辺のユークリッド距離の和、最後から先頭へ閉じる）を求め、倍率 `s = targetMeters / L` とする。
3. 各頂点 (x, y) を、中心から東へ `x·s` m、北へ `y·s` m 移した緯度経度に変換する。
   - 緯度 = 中心緯度 + (y·s) / 地球半径 × 180/π
   - 経度 = 中心経度 + (x·s) / (地球半径 × cos(中心緯度)) × 180/π
   - 地球半径は `EARTH_RADIUS_METERS`（6,371,000m）。
4. ピンIDは `${summary.id}-pin-${番号}`（番号は1始まり）。
5. `initialRegion` は中心を `center`、`latitudeDelta`・`longitudeDelta` をそれぞれ「ピンの緯度（経度）の最大−最小」× `regionPadding` と `minRegionDelta` の大きい方とする。
6. 戻り値（Challenge）: `{ id: \`${summary.id}-${targetMeters}\`, name, symbol, shape, pinCount, targetMeters, initialRegion, initialPins, locationName: areaName }`。

生成した初期ピンは理想の図形なので、そのまま歩けば採点はほぼ満点になる。道路から離れたピンは計画画面で移動してから確定する（`walking-route.md` の確定前検証に従う）。

## 5. 検証

- カタログの全お題 × 全目標距離で、ピン数＝頂点数、ピンIDが一意、周長（`perimeterMeters`）が目標距離±1m、`scoreShape` の合計が99.5以上、全ピンが `initialRegion` の範囲内。
- 範囲外の目標距離と未対応の図形がErrorになる。

自己レビュー: 93/100。カタログの値と順序、単位図形、座標変換、ID、表示範囲、エラー、検証を数値で固定。
