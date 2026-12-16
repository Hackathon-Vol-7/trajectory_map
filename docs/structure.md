# プロジェクト構成

現在存在するファイルを示す。環境変数ファイル、依存パッケージ、Git内部ファイルは掲載しない。
チーム・地図・チェックイン機能の追加予定は [frontend-plan.md](frontend-plan.md) を参照する。

```text
track_mapping/
├── .github/
│   └── workflows/
│       └── ci.yml                  # 現在はmainを対象とするCI
├── api/
│   ├── cmd/
│   │   └── server/
│   │       ├── main.go             # Go API
│   │       └── main_test.go
│   ├── Dockerfile
│   └── go.mod
├── mobile/
│   ├── App.js                      # 現在はAPI接続確認画面
│   ├── app.json
│   ├── package.json
│   ├── package-lock.json
│   └── Dockerfile
├── docs/
│   ├── structure.md                # この構成図
│   ├── frontend-plan.md            # チーム・地図・チェックインの設計計画
│   └── 地図アート対戦アプリ_要件定義書.docx
├── output/
│   └── pdf/
│       └── 地図アート対戦アプリ_要件定義書.pdf
├── AGENTS.md                       # 開発・仕様・ブランチ運用ルール
├── CLAUDE.md
├── README.md
├── compose.yaml
└── Makefile
```

## 作業対象の選び方

- チーム・地図・チェックイン画面の実装前に、`docs/frontend-plan.md` の対象範囲と未確定事項を確認する。
- 詳細仕様は `docs/spec/` の指定分類に追加し、実装より先にレビューする。
- 実装開始時に `mobile/src/` を追加し、実際に作成した構成をこの図へ反映する。
- モバイルUIとAPI呼び出しは `mobile/`、サーバー処理は `api/` に配置する。
- API連携の実装前に、要求・応答・エラー形式を確認する。
- `.env` およびその派生ファイルは参照・読み込みの対象にしない。
