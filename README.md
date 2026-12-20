# Track Mapping

[![CI](https://github.com/Hackathon-Vol-7/trajectory_map/actions/workflows/ci.yml/badge.svg)](https://github.com/Hackathon-Vol-7/trajectory_map/actions/workflows/ci.yml)

React Native（Expo）製モバイルアプリと Go API のスターターです。開発環境の差を小さくするため、API と必要に応じて Metro 開発サーバーを Docker Compose で起動できます。

## 技術スタック

- モバイル: React Native / React / Expo / JavaScript
- API: Go（標準 `net/http`）
- 開発環境: Docker / Docker Compose

## 構成

```text
.
├── api/             # Go API
├── mobile/          # React Native (Expo) アプリ
├── compose.yaml     # 開発用コンテナ定義
├── .env.example     # 環境変数の例
└── Makefile         # よく使うコマンドの短縮形
```

## Docker を使う意味

Docker は、Go や Node.js のバージョン、依存パッケージ、起動コマンドをコンテナに固定します。チームメンバーごとの OS やローカル環境の違いによる「自分の PC では動く」を減らし、同じコマンドで開発環境を再現できます。また、CI や本番用イメージにも同じ Dockerfile を利用しやすくなります。

ただし、React Native の iOS Simulator は macOS/Xcode、Android Emulator は Android Studio などホスト OS の機能を必要とします。そのため本構成では、次の分担を推奨します。

- Go API: Docker 内で実行
- Metro（JavaScript 開発サーバー）: ホスト実行を推奨。必要なら Docker 実行も可能
- Expo Go、iOS Simulator、Android Emulator: ホストまたは実機で実行

## 必要なもの

- Docker Desktop（Docker Compose v2 を含む）
- モバイル確認用に Expo Go、または Xcode / Android Studio
- Metro をホストで動かす場合は Node.js 22 と npm

## Docker の初回準備

### 1. Docker Desktop を起動する

Docker Desktop をインストールして起動します。Mac の場合は Applications から Docker を開き、メニューバーの Docker アイコンが起動完了になるまで待ちます。Windows の場合はスタートメニューから Docker Desktop を開きます。

ターミナルで次のコマンドが成功すれば準備完了です。

```bash
docker --version
docker compose version
docker info
```

`Cannot connect to the Docker daemon` と表示された場合は、Docker Desktop が起動していません。Docker Desktop を起動してから、もう一度実行してください。

### 2. プロジェクトのディレクトリへ移動する

```bash
cd track_mapping
```

この README と `compose.yaml` があるディレクトリで Docker コマンドを実行します。

### 3. 環境変数を用意する

初回だけ `.env.example` をコピーします。

```bash
cp .env.example .env
```

## 開発環境の立ち上げ方（推奨）

React Native のエミュレーターはホスト側で動かし、Go API を Docker で動かします。

### 1. Go API を Docker で起動する

プロジェクトのルートで実行します。

```bash
docker compose up --build api
# または make up
```

初回の `--build` では Go のイメージと依存関係をダウンロードするため、数分かかることがあります。起動後はこのターミナルに API のログが表示されます。

別のターミナルで起動状態を確認できます。

```bash
docker compose ps
```

`api` の STATUS が `Up` または `healthy` なら起動しています。

API の確認:

```bash
curl http://localhost:8080/health
curl http://localhost:8080/api/hello
```

Go ファイルを変更すると Air が自動で再ビルド・再起動します。ログ表示を終了してコンテナも止める場合は `Ctrl + C` を押します。

### 2. React Native をホストで起動する

別のターミナルで実行します。

```bash
cd mobile
npm install
npm start
```

表示された案内から、`i` で iOS Simulator、`a` で Android Emulator、QR コードで Expo Go を開けます。

## バックグラウンドで Docker を起動する

ターミナルを閉じても API を動かしたい場合は `-d` を付けます。

```bash
docker compose up -d --build api
```

バックグラウンド起動後のログは次のコマンドで確認します。ログ表示だけを終了するときは `Ctrl + C` を押します。この操作ではコンテナは停止しません。

```bash
docker compose logs -f api
```

停止するときはプロジェクトのルートで次を実行します。

```bash
docker compose down
```

## 2回目以降の立ち上げ方

Docker Desktop を起動した後、プロジェクトのルートで次を実行するだけです。

```bash
# APIを起動
docker compose up api

# React Nativeを別ターミナルで起動
cd mobile
npm start
```

Dockerfile、`go.mod`、`package.json` など依存関係に関するファイルを変更した場合は、`--build` を付けてイメージを作り直してください。

```bash
docker compose up --build api
```

## Metro も Docker で起動する場合

`mobile` サービスは Compose profile に分けてあり、通常は起動しません。次のコマンドで API と Metro をまとめて起動できます。

```bash
docker compose --profile mobile up --build
# または make mobile
```

初回はイメージ作成と npm パッケージのインストールに時間がかかります。ターミナルに表示された QR コードを Expo Go で読み取ってください。Docker Desktop、VPN、ファイアウォールの設定によっては LAN 接続できないことがあります。その場合は Metro をホストで起動する推奨手順を使用してください。

## 実機・エミュレーターから API へ接続する

`EXPO_PUBLIC_API_URL` は、アプリを実行する端末から見えるアドレスである必要があります。

| 実行先 | 設定例 |
| --- | --- |
| iOS Simulator | `http://localhost:8080` |
| Android Emulator | `http://10.0.2.2:8080` |
| 実機（同じ Wi-Fi） | `http://192.168.x.x:8080`（PC の LAN IP） |

例:

```bash
EXPO_PUBLIC_API_URL=http://10.0.2.2:8080 npm start
```

`.env` を変更して Docker 内の Metro を使う場合は、コンテナを再起動してください。

## よく使う Docker コマンド

```bash
# 起動状態を確認
docker compose ps

# API をバックグラウンド起動
docker compose up -d --build api

# ログを見る
docker compose logs -f api

# API を再起動
docker compose restart api

# API コンテナ内でシェルを開く
docker compose exec api sh

# Go のテストを実行
docker compose run --rm api go test ./...
# または make test

# 停止してコンテナとネットワークを削除
docker compose --profile mobile down
# または make down

# npm パッケージ変更後に mobile イメージを作り直す
docker compose --profile mobile build --no-cache mobile
```

`down` はソースコードを削除しません。依存キャッシュ用の Docker volume も残ります。volume まで削除したい場合だけ `docker compose --profile mobile down -v` を使用してください。

## 本番用 Go イメージ

Go の Dockerfile はマルチステージ構成です。開発用ツールを含まない小さな本番イメージを作成できます。

```bash
docker build --target production -t track-mapping-api:latest ./api
docker run --rm -p 8080:8080 track-mapping-api:latest
```

## CI

GitHub Actions は、`main` ブランチへの push と `main` 向け Pull Request で自動実行されます。

| ジョブ | 確認内容 |
| --- | --- |
| Go API | `gofmt`、`go vet`、race detector付きテスト、カバレッジ生成 |
| React Native | `npm ci`、Expo依存関係チェック、iPhone向けJavaScriptバンドル生成 |
| Docker | Go APIの`production`イメージがビルドできることを確認 |

実行結果はGitHubリポジトリの Actions タブ、またはREADME上部のCIバッジから確認できます。Pull Requestでは、CIがすべて成功してからマージしてください。

```bash
# CIに近いGoの確認をローカルで実行
cd api
gofmt -l .
go vet ./...
go test -race ./...

# CIに近いReact Nativeの確認をローカルで実行
cd ../mobile
npm ci
npx expo install --check
npx expo export --platform ios --output-dir dist

# 本番用Dockerイメージを確認
cd ..
docker build --target production -t track-mapping-api:ci ./api
```

### CDについて

ハッカソン期間中はデプロイ先を設けないため、CDは設定していません。公開先が決まった場合は、現在のCIで検証した`production`イメージをレジストリへ公開し、配備するジョブを追加します。

## トラブルシューティング

- API に接続できない: `curl http://localhost:8080/health` と `docker compose logs api` を確認します。
- Android Emulator だけ接続できない: `localhost` ではなく `10.0.2.2` を使います。
- 実機だけ接続できない: PC と実機を同じ Wi-Fi に接続し、PC の LAN IP を指定します。OS のファイアウォールも確認します。
- 依存関係が反映されない: `package.json` 変更後に mobile イメージを再ビルドします。
- ポートが使用中: `.env` の `API_PORT` または `EXPO_PORT` を変更します。`API_PORT` を変えた場合は `EXPO_PUBLIC_API_URL` も合わせます。

### ブラウザで模擬散歩を試す

発表用の初期エリアは代々木公園の中央広場周辺です。5地点・目標周長1kmで、実機GPSとアプリのバックエンドを使わず、実地図上でチーム作成から図形完成まで確認できます。地図タイルと徒歩経路の取得にはインターネット接続が必要です。

```bash
cd mobile
EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1 npm run web
```

1. 「チームを作る」で名前を入力し、「距離を設定する」へ進む。
2. 地図上のピンを選んで移動先をクリックすると配置を変更できる。ドラッグは地図移動、＋/−は拡縮、「全体」は表示範囲の復帰。
3. 「計画を確認する」→「計画を確定する」を押す。
4. 下部パネルの「ピン1へ歩く」で徒歩経路を取得し、青丸が道路に沿って移動する。速度ボタンで20/100/400倍を切り替え、「一時停止」で停止できる。小さい画面では下部パネルをスクロールする。
5. 到着して停止したら「チェックインする」。次のピンでも繰り返し、5地点で完成する。紫破線がお手本、青線が徒歩経路、緑線が歩行済みの軌跡。

Web地図はOpenStreetMap、徒歩経路はFOSSGISのOSRM徒歩サービスです。経路検索時に選択した座標を外部サービスへ送信します。チームと到達記録はメモリ内で、再読み込みすると初期状態に戻ります。道路から50mより離れたピンは計画確定前に修正してください。通信失敗時は移動せず、再試行できます。結果画面はこのプレビューに含まれません。実位置情報との統合時は `TeamMapFlow` に既存の `locationService` を渡し、`simulation` を省略します。

地図と経路は公開サービスを使う小規模プレビュー向けです。利用条件: [OpenStreetMapタイル](https://operations.osmfoundation.org/policies/tiles/)・[FOSSGIS経路](https://routing.openstreetmap.de/about.html)。接続先と待機時間は `mobile/src/config.mjs` の `mapConfig` で変更できます。
