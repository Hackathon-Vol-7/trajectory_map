# 到達判定サービス仕様（checkin）

担当: バック②
状態: 初版（ハッカソン MVP）
実装: `api/internal/checkin`（距離計算は `api/internal/geo`）

## 1. 目的

メンバーがチェックインを送ったとき、そのピンに「到達した」と認めてよいかをサーバー側で判定する。
アプリ側でも同じ判定をしているが、アプリの判定は書き換えられるため、サーバーでも必ず判定する（要件定義書 FR-C03, BR-10, BR-11）。

DB・HTTP には依存しない純粋な計算処理とする。呼び出し側（API ハンドラー）がピンの位置を DB から読み出し、受信時刻とともに渡す。

二重チェックインの防止（FR-C05）と到達記録の保存（FR-C04）は DB を使うため、本サービスの対象外とし、API ハンドラー側で扱う。

## 2. 入力

| 項目 | 型 | 説明 |
| --- | --- | --- |
| `Pin` | 座標 | 対象ピンの計画位置 |
| `Position.Latitude`・`Position.Longitude` | 小数 | 端末が測った現在地 |
| `Position.Accuracy` | 小数 | 端末が報告した位置の精度（m）。小さいほど正確 |
| `Position.Timestamp` | 日時 | 端末が位置を測った時刻 |
| `Now` | 日時 | サーバーがリクエストを受け取った時刻 |

座標は `Latitude`（緯度、-90〜90）と `Longitude`（経度、-180〜180）を持つ。`Position` はアプリの Position モデル（`latitude`・`longitude`・`accuracy`・`timestamp`）と同じ項目。
名前はアプリ側（`mobile/src/domain.mjs`、`docs/spec/models/team-game.md`）にそろえる。Go の決まりで先頭だけ大文字にする（`latitude` → `Latitude`）。


## 3. 判定の順番

上から順に調べ、最初に当てはまったものを結果とする。

| 順 | 条件 | 結果（`Reason`） | 到達 |
| --- | --- | --- | --- |
| 1 | ピンまたは現在地の座標が範囲外・NaN | エラー `ErrInvalidCoordinate` | — |
| 2 | `Now − Timestamp` が **30 秒** を超える | `stale_position`（位置情報が古い） | × |
| 3 | `Timestamp − Now` が **5 秒** を超える | `future_position`（端末の時刻がずれている） | × |
| 4 | `Accuracy` が 0 未満・NaN・無限大、または **50m** を超える | `low_accuracy`（精度不足） | × |
| 5 | ピンまでの距離が **50m** を超える | `out_of_range`（到達範囲外） | × |
| 6 | 上のどれにも当てはまらない | `ok` | ○ |

距離は `geo.DistanceMeters`（ハバーサイン式、地球半径 6,371,000m）で求める。ちょうど 50m は到達とみなす。

太字の数値は `Config` で変更できる。初期値は `DefaultConfig()` が返し、アプリ側の初期値（`mobile/src/config.mjs`）と同じにする。

| `Config` の項目 | 初期値 | 要件定義書 |
| --- | --- | --- |
| `ArrivalRadiusMeters` | 50m | BR-10（要決定） |
| `MaxAccuracyMeters` | 50m | BR-11（要決定） |
| `MaxPositionAge` | 30 秒 | — |
| `AllowedClockSkew` | 5 秒 | FRAUD-01 |

## 4. 出力

| 項目 | 説明 |
| --- | --- |
| `Eligible` | 到達と認めるなら true |
| `Reason` | 3 章の結果コード |
| `Distance` | ピンまでの距離（m、小数第 1 位に四捨五入）。2〜4 で判定が終わった場合も計算して返す |

`Reason` は機械判定用のコードとし、利用者向けの文言はアプリ側で用意する（要件定義書 10.1）。

| `Reason` | アプリで表示する文言の例 |
| --- | --- |
| `ok` | 到達圏内 |
| `stale_position` | 位置情報が古くなりました。再測位してください |
| `future_position` | 端末の時刻を確認して、再測位してください |
| `low_accuracy` | 位置の精度が足りません。再測位してください |
| `out_of_range` | 到達範囲外 |

## 5. 未決定事項

- 半径と精度の値（要件定義書 D-02）。実機で試して調整する。
- PostGIS 導入後は、距離計算を `ST_DWithin` に置き換えてもよい。その場合も判定の順番と結果コードは変えない。
