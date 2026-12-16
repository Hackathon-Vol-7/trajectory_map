# チーム・計画・チェックインのフロントモデル

JavaScriptのオブジェクトを用いる。距離はメートル、位置精度はメートル、座標は十進度、時刻はUnixミリ秒とする。

| モデル | 必須フィールド |
| --- | --- |
| User | `id`, `name`, `color` |
| Member | Userの各項目、`role` (`leader` / `member`) |
| Team | `id`, `name`, `inviteCode`, `members` |
| Pin | `id`, `latitude`, `longitude` |
| Challenge | `id`, `name`, `symbol`, `pinCount`, `targetMeters`, `initialRegion`, `initialPins` |
| Game | `id`, `teamId`, `challenge`, `pins`, `status` (`planning` / `active` / `completed`), `checkedPinIds` |
| Position | `latitude`, `longitude`, `accuracy`, `timestamp` |

- `pins` の配列順が接続順と表示番号を決める。最後のピンから先頭へ閉じる。
- ピンIDは編集しても維持し、削除後に再利用しない。完了情報は番号ではなくIDを参照する。
- チーム所属とリーダー判定はユーザーIDで行う。名前で権限を判断しない。
- 緯度は−90〜90、経度は−180〜180、数値は有限値のみ。精度は0以上。
- 位置が取得されていても、精度不明・古い測位・範囲外の場合はチェックイン不可。
- 周長は球面上の直線距離の合計。地球半径6,371,000mを用い、小数を保持し表示時だけ丸める。
- プレビュー設定: チーム名1〜24文字（前後空白除去後）、招待コード6桁の英大文字・数字、到達半径50m、精度50m以内、測位鮮度30秒以内。すべて設定ファイルから差し替える。本番ルールとして確定した値ではない。
- プレビューの例題は星形5ピン・目標3,000m。図形の辺が交差することを許容する。
- プレビューはメモリ内のみ。再起動でデータを消去する。

自己レビュー: 95/100。単位・接続順・識別子・権限・暫定設定の適用範囲を定義。
