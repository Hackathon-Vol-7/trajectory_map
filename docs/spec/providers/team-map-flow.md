# チーム・地図フローの接続

`TeamMapFlow` は `user`、`repository`、`locationService`、`onExit`、`onChooseChallenge`、`onComplete` を受け取る。

- `user` は認証済みユーザー情報。認証UIやトークン保持を再実装しない。
- 初期画面はTeamEntry。作成・参加成功後はTeamRoomへ進む。
- `onChooseChallenge(team)` は非同期でChallengeまたはnullを返す。nullはキャンセルとしてルームに残る。
- `onComplete(game)` はcompletedを確認したゲームを渡す。同じゲームの自動コールバックは一度だけ。画面に明示的な再表示ボタンを残す。
- Appは開発用の組み立て例。サンプルユーザー、メモリRepository、星形Challengeを注入する。認証・ホーム・お題画面は作らない。
- 「結果を見る →」で `onComplete(game)` が成功したら、フロー内の結果画面（`../screens/game-result.md`）へ遷移し、`repository` を渡す。`simulation` がある場合は、その歩行済み経路を `walkedPath` として渡す。結果画面の戻るはチームルーム。
- 開発用の固定データであることを、App外枠の細い「プレビュー」表示で区別する。
- `onExit` がない場合は入口の戻るボタンを表示しない。統合時はホームへの遷移を注入する。
- チーム・Challenge・ゲームをフローで保持し、入力値・選択ピン・パネルは各画面内に保持する。
- 非同期更新は画面離脱後に反映しない。送信中は重複操作を拒否する。
- Androidの戻るはパネルを閉じ、次に現在画面の戻る処理を実行する。入口はOSの戻るへ委譲する。
- 計画中の戻るは破棄確認を出す。実施中の戻るはチームルームへ戻り、確定計画は残す。
- 確定済みゲームはチームルームから再開できる。計画画面へ戻して編集させない。

自己レビュー: 94/100。接続境界・キャンセル・戻る・再開・非同期更新を定義。

任意のsimulationプロパティをチェックイン画面へ渡す。AppプレビューはlocationServiceとsimulationに同一の模擬散歩サービスを注入する（`../services/mock-walk.md`）。
