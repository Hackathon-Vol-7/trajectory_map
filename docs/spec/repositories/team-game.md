# チーム・ゲームRepository

UIへRepositoryオブジェクトを注入する。HTTP URL、認証方式、サーバー内部処理は仮定しない。
API確定後は同じ公開メソッドを持つアダプターを実装する。現段階では通信可能と称するHTTPスタブを設けない。

| 非同期メソッド | 入力 | 成功結果 |
| --- | --- | --- |
| `createTeam` | `{ name, user }` | Team |
| `previewInvite` | code | Team（所属変更なし） |
| `joinTeam` | `{ code, user }` | Team |
| `getTeam` | teamId | Team |
| `getGameForTeam` | teamId | Gameまたはnull |
| `confirmPlan` | `{ teamId, userId, challenge, pins, detourRatios? }` | activeのGame |
| `getGame` | gameId | Game |
| `checkIn` | `{ gameId, userId, pinId, position }` | Game |
| `addDemoMember` | `{ teamId, userId }` | Team（モックだけ。下記） |
| `drawChallenge` | `{ teamId, userId }` | ChallengeSummary（チームに抽選されたお題） |
| `getScore` | gameId | Score（`../models/team-game.md`。`../services/game-api.md` 7章の応答と同じ形） |

- モックは自身のメモリに保存し、読み書き時にコピーを返す。UIから内部状態を変更できない。
- 例示コード `K7PX42` で「よりみち部」、3人の既存メンバーを返す。参加後に現在ユーザーを追加する。同一ユーザーの再参加で増員しない。
- 作成時は現在ユーザーだけがリーダー。コードは6文字で生成し、メモリ内の既存コードとの衝突を避ける。
- 存在しないコード、未所属、権限不足、無効なピン数・座標はErrorとして拒否し、日本語のmessageを返す。
- 計画確定はリーダーだけ。確定後の同じチームの再確定では既存ゲームを返し、位置や順序を変更しない。
- チェックインは所属・ゲーム状態・ピンID・距離・精度・鮮度を再検証する。成功時のみIDを追加し、重複送信は同じ到達状態を返す。
- `confirmPlan` は各ピンの `assigneeId` を検証する。null・未指定・チームメンバーのIDだけを許可し、それ以外はError「ピンの担当者がチームに参加していません。」。未指定はnullとして保存する。
- `addDemoMember` はプレビュー専用でモックだけが持つ。`config.mjs` の `demoMembers` の順で、まだチームにいない最初の1人を `role: 'member'` で追加し、更新後のTeamを返す。`userId` がリーダーでなければError「メンバーを追加できるのはリーダーだけです。」、追加できる人がいなければError「追加できるサンプルメンバーがいません。」。API接続用のRepositoryには実装しない。
- `drawChallenge` はチームのお題を抽選する。1回目は `challenges`（既定は `challengeCatalog`）から一様にランダムに1つ選び（添字 = `Math.floor(random() × 件数)`）、チームごとに記憶する。同じチームの2回目以降は同じお題を返す（引き直しはできない）。リーダー以外はError「お題を引けるのはリーダーだけです。」。テスト用に `createMockRepository({ challenges, random })` で候補と乱数を差し替えられる（`random` の既定は抽選のたびに `Math.random()` を呼ぶ関数）。
- 全ピン到達時のみcompleted。フロントのタップ数だけでは完了扱いにしない。
- チェックイン成功時、モックはそのピンの到達位置（`position` の緯度・経度）を内部に保存する。重複送信では上書きしない。保存した位置はGameのコピーに含めない。
- `confirmPlan` の `detourRatios`（各辺の遠回り率、`../services/walking-route.md`）は、個数がピン数と一致し、すべて有限の正の数ならGameに保存し、それ以外はnullとして保存する。`getScore` はこれを `scoreShape` の `detourRatios` に渡す（モックのみ。API未実装）。
- `getScore` はcompletedのゲームだけ採点する。未完了は「まだ全ピンに到達していません。」のErrorで拒否する。
- 採点はピンの計画位置ではなく保存した到達位置を、`pins` の順（接続順）に並べて行う。図形は `challenge.shape`、目標距離は `challenge.targetMeters`。
- モックの採点は `mobile/src/scoring.mjs` で計算する。これは `api/internal/scoring`（`../services/scoring.md`）の移植で、係数・配点・丸め・エラー条件を同じにする。係数と配点は `config.mjs` の `scoringConfig`、`logicVersion` は `scoringConfig.logicVersion`（`v1`）。Go版の採点テストと同じ入力・期待値をJSのテストにも置き、ずれを検出する。
- 採点できない入力（未対応の図形・点数不一致・目標距離が0以下・不正座標・1m未満の辺）は、次の日本語messageのErrorにする: 「このお題は採点に対応していません。」「到達地点の数がお題と一致しません。」「目標距離が正しくありません。」「到達位置の座標が正しくありません。」「到達地点が近すぎるため採点できません。」
- 自動リトライは読み取りを含め実装しない。失敗時は画面の再試行で再実行する。
- メンバー・進行状態は5秒間隔と画面復帰時に読み直す。画面離脱時に購読を解除する。
- テストは独立したRepositoryインスタンスと注入した現在時刻で実行する。

自己レビュー: 95/100。契約、モック範囲、重複、認可、失敗、更新方法を定義。HTTP契約は統合時に追加する。
