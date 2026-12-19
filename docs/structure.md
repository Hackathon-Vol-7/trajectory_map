# プロジェクト構成

現在存在するファイルを示す。環境変数ファイル、依存パッケージ、ビルド成果物（`mobile/dist/`、`mobile/dist-web/`）、Git内部ファイルは掲載しない。

```text
track_mapping/
├── .github/
│   └── workflows/
│       └── ci.yml                      # mainを対象とするCI（Go API・モバイルテスト・Dockerビルド）
├── api/
│   ├── cmd/
│   │   └── server/
│   │       ├── main.go                 # Go API
│   │       └── main_test.go
│   ├── .air.toml
│   ├── .dockerignore
│   ├── Dockerfile
│   └── go.mod
├── mobile/
│   ├── App.js                          # プレビュー用の組み立て（モックRepository・デモデータを注入）
│   ├── app.json                        # Expo設定（expo-locationの権限文言）
│   ├── package.json                    # test = test:logic + test:ui
│   ├── package-lock.json
│   ├── Dockerfile
│   ├── .dockerignore
│   ├── src/
│   │   ├── TeamMapFlow.js              # 画面遷移の制御（entry/create/join/room/planning/checkin/result）
│   │   ├── config.mjs                  # ルール値とデモデータ
│   │   ├── domain.mjs                  # 検証・距離・到達判定などの純粋ロジック
│   │   ├── scoring.mjs                 # 採点（api/internal/scoring の移植）
│   │   ├── challenges.mjs              # お題の単位図形と計画用Challengeの生成
│   │   ├── hooks.js                    # useAsyncAction / useBack / usePolling
│   │   ├── theme.js                    # 色・タイポグラフィ
│   │   ├── components/
│   │   │   ├── ui.js                   # Button / IconButton / Screen / BottomSheet / Message など
│   │   │   ├── Avatar.js
│   │   │   ├── SimulationControls.js   # 模擬散歩の速度・歩行操作
│   │   │   ├── Icon.js
│   │   │   ├── LocationPermissionSheet.js
│   │   │   ├── ShapeIcon.js            # お題の図形アイコン
│   │   │   ├── PinBadge.js             # 一覧用のピン番号の丸
│   │   │   └── TeamIllustration.js
│   │   ├── features/
│   │   │   ├── challenge/              # ChallengeDetail（抽選されたお題と目標距離の選択）
│   │   │   ├── team/                   # TeamEntry / TeamCreate / TeamJoin / TeamRoom / TeamPreview
│   │   │   ├── planning/               # PlanningMap / PlanConfirmationSheet / AssigneePicker
│   │   │   ├── checkin/                # CheckInMap
│   │   │   └── result/                 # GameResult（完成図形と採点結果）
│   │   ├── map/
│   │   │   ├── GameMap.native.js       # react-native-maps による地図
│   │   │   ├── GameMap.web.js          # Web用のLeaflet実地図
│   │   │   └── MapLayout.js            # 地図と下部パネルのレイアウト
│   │   ├── repositories/
│   │   │   └── mockRepository.mjs      # 端末内のモックRepository
│   │   └── services/
│   │       ├── location.js             # expo-location のラッパー
│   │       ├── walkingRoute.mjs       # 徒歩経路API・座標検証・リクエスト間隔制御
│   │       ├── mockLocation.mjs       # GPS不要の模擬散歩サービス（模擬メンバーの散歩を含む）
│   │       ├── useLocation.js          # 権限・測位状態のフック
│   │       └── useRoadOutline.js       # 道路に沿った図形の線を取得するフック
│   └── tests/
│       ├── domain.test.mjs             # npm run test:logic
│       ├── walkingRoute.test.mjs      # 徒歩経路とエラー処理
│       ├── mockLocation.test.mjs      # 模擬歩行と停止処理
│       ├── repository.test.mjs         # npm run test:logic
│       ├── scoring.test.mjs            # 採点（Go版と同じ入力・期待値）
│       └── ui/
│           └── flow.test.mjs           # npm run test:ui（Webエクスポートをjsdomで操作）
├── docs/
│   ├── structure.md                    # この構成図
│   ├── frontend-plan.md                # チーム・地図・チェックインの設計計画
│   ├── 地図アート対戦アプリ_要件定義書.docx
│   └── spec/
│       ├── components/                 # game-map / location-permission-sheet / plan-confirmation-sheet / shared-ui / shape-icon / assignee-picker / pin-badge
│       ├── models/                     # team-game
│       ├── providers/                  # team-map-flow
│       ├── repositories/               # team-game
│       ├── screens/                    # team-entry / team-create / team-join / team-room / planning-map / checkin-map / game-result / challenge-detail
│       ├── services/                   # location / mock-walk / mock-teammates / walking-route / challenge-catalog / scoring / game-api など
│       └── themes/                     # mobile
├── output/
│   └── pdf/
│       └── 地図アート対戦アプリ_要件定義書.pdf
├── AGENTS.md                           # 開発・仕様・ブランチ運用ルール
├── CLAUDE.md
├── README.md
├── compose.yaml
└── Makefile
```

## 作業対象の選び方

- 画面の変更は `mobile/src/features/` の該当画面と、`docs/spec/screens/` の同名仕様を対象にする。
- 地図表示の変更は `mobile/src/map/` と `docs/spec/components/game-map.md` を対象にする。ネイティブとWebの両実装を確認する。
- 位置情報の変更は `mobile/src/services/` と `docs/spec/services/location.md` を対象にする。
- 仕様を先に更新し、実装後に `npm test`（`mobile/` で実行）でロジックとUIフローを確認する。
- API連携の実装前に、要求・応答・エラー形式を確認し、`mockRepository.mjs` と同じインターフェースのRepositoryを追加する。
- モバイルUIとAPI呼び出しは `mobile/`、サーバー処理は `api/` に配置する。
- `.env` およびその派生ファイルは参照・読み込みの対象にしない。
