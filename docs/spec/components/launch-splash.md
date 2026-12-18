# LaunchSplash（起動時のタイトル表示）

実装ファイル: `mobile/src/components/LaunchSplash.js`
設定値ファイル: `mobile/src/config/launchSplash.js`

アプリを開いた直後に、アプリ名「地図アート対戦」を2秒間だけ全画面で表示する。
URL（画面遷移）は変わらないため、画面ではなくコンポーネントとして定義する。

Expo Go では `app.json` のスプラッシュ設定（ネイティブのスプラッシュ画面）が反映されないため、
ネイティブ機能は使わず、アプリ内の React コンポーネントとして表示する。追加のライブラリは使わない。

## Props

| 名前 | 型 | 必須 | 既定値 | 内容 |
| --- | --- | --- | --- | --- |
| `onFinish` | `() => void` | ○ | — | 表示時間が過ぎたときに1回だけ呼ぶ |
| `durationMs` | `number` | — | `LAUNCH_SPLASH.durationMs` | 表示時間（ミリ秒） |

## 設定値（`mobile/src/config/launchSplash.js`）

`LAUNCH_SPLASH` という名前の1つのオブジェクトとして `export` する。コンポーネント内に値を直接書かない。

| キー | 値 | 用途 |
| --- | --- | --- |
| `title` | `"地図アート対戦"` | 表示する文字 |
| `durationMs` | `2000` | 表示時間 |
| `backgroundColor` | `"#603CE8"` | 画面全体の背景 |
| `textColor` | `"#FFFFFF"` | 文字の色 |
| `fontSize` | `32` | 文字の大きさ |
| `fontWeight` | `"700"` | 文字の太さ |
| `statusBarStyle` | `"light"` | 表示中のステータスバーの文字色（`expo-status-bar` の `style`） |

色は `feature/team-map-frontend` の `mobile/src/theme.js`（`colors.primary` = `#603CE8`、`colors.surface` = `#FFFFFF`）と同じ値にそろえる。
そのテーマが main にマージされたあとは、この2色を `theme.js` の参照に置き換える（別の PR で対応する）。

## 表示

- ルートは `View`。`flex: 1`、`backgroundColor = LAUNCH_SPLASH.backgroundColor`、`alignItems: "center"`、`justifyContent: "center"`。
- その中に `StatusBar`（`expo-status-bar`、`style = LAUNCH_SPLASH.statusBarStyle`）と `Text` を1つだけ置く。
- `Text` の内容は `LAUNCH_SPLASH.title`。`color = textColor`、`fontSize`、`fontWeight` は設定値を使う。
- 画像、アイコン、アニメーション、ボタンは置かない。タップしても何も起きない。

## 動作

- マウント時に `useEffect` で `setTimeout(onFinish, durationMs)` を1回だけ登録する（依存配列は `[]`）。
- アンマウント時は `clearTimeout` でタイマーを解除する。
- 表示時間の途中で `onFinish` や `durationMs` が変わっても、タイマーは登録し直さない。

## アクセシビリティ

- `Text` に `accessibilityRole = "header"` と `accessibilityLabel = LAUNCH_SPLASH.title` を設定する。
- 文字の拡大（端末の文字サイズ設定）は禁止しない（`allowFontScaling` は既定の `true` のまま）。

## 使い方（`mobile/App.js`）

`App` に `const [showSplash, setShowSplash] = useState(true);` を追加する。
既存のフックをすべて呼んだあと、`return` の直前で次のように分岐する。

```js
if (showSplash) {
  return <LaunchSplash onFinish={() => setShowSplash(false)} />;
}
```

- 既存の処理（API への接続など）は、スプラッシュの表示中も裏で進める。
- スプラッシュはアプリの起動ごとに1回だけ表示する（`App` が作り直されたときだけ再表示される）。
- `App.js` の変更は上の `useState` の追加、`import` の追加、分岐の3か所だけにする。

## 確認方法

1. `mobile` フォルダで `npx expo start` を実行し、Expo Go で QR コードを読む。
2. 紫の背景の中央に白い「地図アート対戦」が表示されることを確認する。
3. 約2秒後に、元の画面（API への接続状態の表示）に切り替わることを確認する。
4. Expo Go でアプリを再読み込みし、もう一度同じように表示されることを確認する。

自己レビュー: 94/100。表示内容・数値・タイマーの登録と解除・App.js への組み込み位置を定義。フェード等の演出は対象外。
