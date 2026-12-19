# 地図共通部品

- props: `pins`, `checkedPinIds`, `selectedPinId`, `onSelectPin`, `onMapPress`, `onMovePin`, `region`, `position`, `centerRequest`, `editable`, `bottomPadding`, `walkingPath`, `walkedPath`, `teammates`, `outlinePath`。
- 図形の線（お手本、紫の破線）: `outlinePath`（既定値は空配列。道路に沿った輪郭、`../services/walking-route.md`）が2点以上ならそれを描く。そうでなければpinsの順に直線で結び、3点以上は最後を先頭へ接続する。徒歩経路を青、歩行済み軌跡を緑で重ねる。
- ピンは番号・到達チェックを表示。選択中は黄色の外周。座標更新でピンIDは変えない。
- 現在位置は青い点と半透明の精度円。未取得なら表示しない。
- 編集可能な場合だけ地図タップとドラッグを編集イベントとして通知する。
- 地図移動・拡縮は計画確定後も可能。`centerRequest` が変化したときだけ現在地へ移動し、継続測位でユーザーの地図操作を奪わない。ポーリングによる再取得で `region`・`pins`・`position` のオブジェクト参照が変わっても、カメラは移動しない。
- パネルでピンが隠れないように表示領域を調整する。
- ネイティブはreact-native-maps。WebはLeafletとOpenStreetMap標準タイルを使用する。利用条件と帰属表示は `../services/walking-route.md` に従う。
- 地図と同じピン情報にアクセスできる地点一覧を画面側に設ける。
- `MapLayout`（地図・浮動ヘッダー・下部パネルの共通配置）は `onLocate` が未指定のとき「現在地を表示」ボタンを描画しない。
- 地図右側の操作ボタンは右端から18の1列に並べ、互いと帰属表示に重ねない。寸法は `mapConfig.controls`（`size` 44、`gap` 12、`attributionHeight` 38）に集約する。
  - 「現在地を表示」（`MapLayout`）: 下端を、パネル上端から Webは `attributionHeight + gap`、ネイティブは `gap` の位置に置く。
  - Webの拡大・縮小・全体（`GameMap.web`）: 白背景・角丸12の1枚のカードに縦に3つ（各44×44、間に1pxの `colors.line` の区切り）。カードの下端は、現在地ボタンがある画面（`reserveLocate` が真）ではその上端から `gap` 上、ない画面では帰属表示の上端から `gap` 上。「全体」の文字は13px。
  - 帰属表示は高さ `attributionHeight` の帯で、ボタンに隠れない。

自己レビュー: 94/100。編集イベント、表示状態、中心移動、Webの制約を定義。

## 模擬散歩プレビュー
Webのドラッグ・全体復帰操作と、徒歩経路・歩行済み軌跡の表示は `../services/mock-walk.md` に従う。地図移動はピン座標と現在地に影響しない。

## メンバーの現在地と軌跡

`teammates`（既定値は空配列）は `{ id, name, color, position, trail }` の配列。`color` は地図用の濃い色コード（画面側で `trailColors[色名]`（`../themes/mobile.md`）に変換して渡す。未知の色名は `trailColors.mint`）。

- 軌跡: `trail` が2点以上なら、幅6・不透明度0.9の白い線の上に、幅4・不透明度0.9のメンバー色の線を重ねる。お手本の破線より上、自分の徒歩経路（青）・歩行済み軌跡（緑）より下に描く。
- 現在地: `position` があれば、直径24の円（塗りはメンバー色、枠は2pxの白、影 `0 1px 4px #0005`）の中央に表示名の1文字目（12px・太字・白）を表示する。Webは `aria-label`、ネイティブは `title` に「{表示名}の現在地」。タップしても何も起きない。
- メンバーの移動でカメラは動かない。
