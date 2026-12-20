# 計画・チェックイン・採点 API 仕様（game-api）

担当: バック②
状態: 初版（ハッカソン MVP）。バック①・フロントと要確認の点は 8 章にまとめる。
関連: `docs/spec/repositories/team-game.md`（フロントの Repository）、`docs/spec/services/checkin.md`、`docs/spec/services/scoring.md`

## 1. 目的

フロントの Repository（`confirmPlan` / `getGame` / `checkIn`）をモックから本物の API に差し替えられるように、HTTP の契約を定める。あわせて採点結果を取得する API を追加する。

フロントのモデル（`docs/spec/models/team-game.md`）の名前と単位をそのまま使う。フロントのアダプターは、受け取った JSON をほぼそのまま画面に渡せる。

## 2. 共通ルール

| 項目 | ルール |
| --- | --- |
| URL | `/api/v1` から始める |
| 形式 | リクエスト・レスポンスとも JSON（UTF-8） |
| 認証 | `Authorization: Bearer <トークン>`。トークンの発行と検証はバック①。サーバーはセッションを保持するテーブルをトークンで検索し、ユーザーを決める。**操作したユーザーはトークンから決める**（本文の `userId` は使わない） |
| 座標 | `latitude`・`longitude`（十進度）。緯度 −90〜90、経度 −180〜180、有限値のみ |
| 距離・精度 | メートル（小数） |
| 時刻 | Unix ミリ秒（数値） |
| ID | 文字列 |

### 2.1 エラーの形

```json
{
  "error": {
    "code": "out_of_range",
    "message": "到達範囲外です。ピンに近づいてから再度チェックインしてください。",
    "traceId": "c0a8012e-...",
    "details": { "distanceMeters": 72.4 }
  }
}
```

| 項目 | 説明 |
| --- | --- |
| `code` | 機械判定用のコード（各 API の表を参照） |
| `message` | 利用者にそのまま見せられる日本語。フロントのアダプターは `new Error(message)` にして投げればよい |
| `traceId` | 問い合わせ用の追跡 ID |
| `details` | 追加情報。無い場合は省略 |

全 API 共通のエラー:

| HTTP | `code` | 条件 |
| --- | --- | --- |
| 400 | `invalid_request` | JSON が読めない、必須項目が無い、型・範囲が違う |
| 401 | `unauthorized` | トークンが無い・無効 |
| 403 | `not_member` | 対象のチームに所属していない |
| 404 | `not_found` | チーム・ゲーム・ピンが存在しない |
| 500 | `internal_error` | サーバー内部のエラー |

## 3. データの形

### 3.1 Game

フロントの Game モデルと同じ形。

```json
{
  "id": "game-123",
  "teamId": "team-45",
  "challenge": {
    "id": "challenge-star",
    "name": "星を描こう",
    "symbol": "★",
    "shape": "star",
    "pinCount": 5,
    "targetMeters": 3000
  },
  "pins": [
    { "id": "pin-1", "latitude": 35.68404, "longitude": 139.7671 }
  ],
  "status": "active",
  "checkedPinIds": ["pin-1"],
  "checkedBy": { "pin-1": "user-1" }
}
```

| 項目 | 説明 |
| --- | --- |
| `challenge.shape` | 採点に使う図形。`scoring.md` 2 章の値（`triangle` / `square` / `pentagon` / `hexagon` / `star` / `rectangle` / `rhombus`）。**フロントのモデルに追加が必要**（8 章） |
| `pins` | 配列の順番が接続順。最後のピンから先頭へ閉じる |
| `status` | `planning`（計画中）/ `active`（実施中）/ `completed`（全ピン到達） |
| `checkedPinIds` | 到達済みのピン ID。到達した順 |
| `checkedBy` | 到達済みピン ID → チェックインした利用者 ID。結果画面の「チェックインした人」に使う。**API は未実装（モック Repository のみ対応）** |

### 3.2 Position（チェックインで送る現在地）

フロントの Position モデルと同じ形。端末で取得した値をそのまま送る。

```json
{ "latitude": 35.68401, "longitude": 139.76712, "accuracy": 12.5, "timestamp": 1797480000000 }
```

| 項目 | 説明 |
| --- | --- |
| `accuracy` | 位置の精度（m） |
| `timestamp` | 端末が測位した時刻（Unix ミリ秒） |

## 4. 計画を確定する

フロントの `confirmPlan` に対応する。チームのリーダーが、ピンの位置と接続順を確定する。確定後はピンを変更できない。

```
POST /api/v1/teams/{teamId}/game/plan
```

リクエスト:

```json
{
  "pins": [
    { "id": "pin-1", "latitude": 35.68404, "longitude": 139.7671 },
    { "id": "pin-2", "latitude": 35.6789, "longitude": 139.76916 }
  ]
}
```

- お題（図形・ピン数・目標距離）は**サーバーに保存されているチームのゲームのものを使う**。フロントから送られたお題は信用しない。
- ピン ID はフロントが付けたものを保存する。

処理:

1. ログイン中のユーザーがチームのリーダーか確認する。
2. チームのゲームを取得する。
3. ゲームがすでに `active` または `completed` なら、**何も変更せずに今のゲームを返す**（重複送信への対策。フロントのモックと同じ）。
4. ピンを検証する（数がお題の `pinCount` と一致、座標が範囲内、ID が重複しない、どの 2 点も 1m 以上離れている）。
5. ピンを接続順に保存し、ゲームを `active` にする。

成功: `200`、Game（`status` は `active`）

エラー:

| HTTP | `code` | 条件 |
| --- | --- | --- |
| 403 | `not_leader` | リーダーではない |
| 404 | `not_found` | チームにゲームが無い |
| 422 | `invalid_plan` | 4 の検証に失敗。`message` に理由（例: 「5個のピンを配置してください。」） |

## 5. ゲームを取得する

フロントの `getGame` に対応する。チェックイン画面が 5 秒ごとに呼ぶ。

```
GET /api/v1/games/{gameId}
```

成功: `200`、Game

他チームのゲームは `403 not_member`。他チームの計画やチェックイン前の位置を見せない（要件定義書 AC-09）。

## 6. チェックインする

フロントの `checkIn` に対応する。

```
POST /api/v1/games/{gameId}/pins/{pinId}/checkins
```

リクエスト:

```json
{ "position": { "latitude": 35.68401, "longitude": 139.76712, "accuracy": 12.5, "timestamp": 1797480000000 } }
```

処理:

1. ログイン中のユーザーがチームのメンバーか確認する。
2. ピンがこのゲームのものか確認する。
3. ピンが**すでに到達済みなら、何も変更せずに今のゲームを返す**（重複送信への対策。要件定義書 FR-C05）。
4. ゲームが `active` でなければエラー。
5. 到達判定（`checkin.md`）を行う。受信時刻はサーバーの現在時刻を使う。
6. 到達なら到達記録を保存し、`checkedPinIds` にピン ID を追加する。到達記録には利用者、ピン、緯度・経度、精度、端末の測位時刻、サーバーの受信時刻を残す（BR-12、FRAUD-01）。
7. すべてのピンに到達したら、ゲームを `completed` にして採点（`scoring.md`）を行い、結果を保存する。採点には**チェックイン時の実際の位置**を、計画の接続順で並べて使う。

3〜7 は同じピンへの同時送信でも到達記録が 1 件になるよう、DB のトランザクションと一意制約（ゲーム ID＋ピン ID）で守る。

到達判定（5）は、DB に保存する前の、リクエストで届いた値で行う。DB の列の精度（8.1 章）は判定に影響しない。

成功: `200`、更新後の Game

エラー:

| HTTP | `code` | 条件 |
| --- | --- | --- |
| 409 | `game_not_active` | ゲームが `active` ではない |
| 422 | `stale_position` | 位置情報が古い |
| 422 | `future_position` | 端末の時刻がずれている |
| 422 | `low_accuracy` | 精度不足 |
| 422 | `out_of_range` | 到達範囲外 |

422 のときは `details.distanceMeters` にピンまでの距離を入れる。

| `code` | `message` |
| --- | --- |
| `stale_position` | 位置情報が古くなりました。再測位してください。 |
| `future_position` | 端末の時刻を確認して、再測位してください。 |
| `low_accuracy` | 位置の精度が足りません。再測位してください。 |
| `out_of_range` | 到達範囲外です。ピンに近づいてから再度チェックインしてください。 |

## 7. 採点結果を取得する

結果画面（SC-09）で使う。フロントの Repository に `getScore(gameId)` の追加が必要（8 章）。

```
GET /api/v1/games/{gameId}/score
```

成功: `200`

```json
{
  "gameId": "game-123",
  "logicVersion": "v1",
  "total": 93.4,
  "shape": {
    "points": 63.8,
    "accuracy": 91.2,
    "angleAccuracy": 93.0,
    "sideAccuracy": 89.4,
    "anglesDeg": [92.0, 88.0, 95.0, 85.0],
    "sideLengthsMeters": [500.0, 480.0, 520.0, 470.0]
  },
  "distance": {
    "points": 29.6,
    "accuracy": 98.5,
    "perimeterMeters": 1970.0,
    "targetMeters": 2000.0
  }
}
```

各項目の意味は `scoring.md` 5 章と同じ。名前だけ JSON 向けに変える（`SideLengthsM` → `sideLengthsMeters` など）。`anglesDeg[i]` と `sideLengthsMeters[i]` は `pins[i]` に対応する。

`logicVersion` は採点式の版。採点式を変えたときに、どの式で採点したかを区別する（要件定義書 9 章 Score）。

エラー:

| HTTP | `code` | 条件 |
| --- | --- | --- |
| 409 | `game_not_completed` | まだ全ピンに到達していない |

## 8. 決定事項と要確認事項

### 8.1 決定事項（バック①と合意、2026-12-18）

| 内容 | 決定 |
| --- | --- |
| ユーザーの特定 | セッションを保持するテーブルをトークンで検索して、ユーザー情報を得る（バック①） |
| チームとゲーム | チームは常にゲームを 1 つ持つ。4 章の「チームの今のゲーム」はこれを指す |
| チーム作成の流れ | 計画を確定したあとに、招待コードで仲間を集める（招待コードの画面は計画確定のあと）。そのため計画確定の時点では、チームのメンバーはリーダーだけでもよい |
| PostGIS | 使わない。距離の計算は Go（`api/internal/geo`）で行う |
| 位置と時刻の保存 | 緯度・経度・タイムスタンプを `REAL` 型の列で保存する |

### 8.2 要確認事項

| 相手 | 内容 |
| --- | --- |
| バック① | トークンからユーザーを探す処理を、全 API 共通のミドルウェアとして用意するか（Gin の `c.Set("userId", ...)` で渡すなど） |
| バック① | お題に `shape` を持たせてもらう |
| バック① | テーブル（pins・check_ins・scores）を誰が作るか |
| バック① | エラーの形（2.1 章）を API 全体で共通にするか |
| フロント | 招待コードの画面を計画確定のあとに移す（8.1 章「チーム作成の流れ」） |
| フロント | Challenge モデルに `shape` を追加 |
| フロント | Repository に `getScore(gameId)` を追加 |
| フロント | チェックイン失敗時、`message` をそのまま表示してよいか |
| フロント | `getGameForTeam` の API（`GET /api/v1/teams/{teamId}/game` を想定）はゲーム作成と一緒にバック①が作るか |

## 9. 自己レビュー

- 10 人が読んで同じ API を作れるか: URL、メソッド、入力、出力、エラーコード、処理順、重複時の振る舞いを定義した。90/100。
- 認証の方法、チームとゲームの持ち方、DB の方針は 8.1 章で決まった。残りは 8.2 章の要確認事項。決まり次第この文書を更新する。
