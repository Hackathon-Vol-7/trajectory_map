# Track Mapping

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

## 最短の起動手順（推奨）

### 1. 環境変数を用意する

```bash
cp .env.example .env
```

### 2. Go API を Docker で起動する

```bash
docker compose up --build api
# または make up
```

API の確認:

```bash
curl http://localhost:8080/health
curl http://localhost:8080/api/hello
```

Go ファイルを変更すると Air が自動で再ビルド・再起動します。

### 3. React Native をホストで起動する

別のターミナルで実行します。

```bash
cd mobile
npm install
npm start
```

表示された案内から、`i` で iOS Simulator、`a` で Android Emulator、QR コードで Expo Go を開けます。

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
# API をバックグラウンド起動
docker compose up -d --build api

# ログを見る
docker compose logs -f api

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

## トラブルシューティング

- API に接続できない: `curl http://localhost:8080/health` と `docker compose logs api` を確認します。
- Android Emulator だけ接続できない: `localhost` ではなく `10.0.2.2` を使います。
- 実機だけ接続できない: PC と実機を同じ Wi-Fi に接続し、PC の LAN IP を指定します。OS のファイアウォールも確認します。
- 依存関係が反映されない: `package.json` 変更後に mobile イメージを再ビルドします。
- ポートが使用中: `.env` の `API_PORT` または `EXPO_PORT` を変更します。`API_PORT` を変えた場合は `EXPO_PUBLIC_API_URL` も合わせます。
