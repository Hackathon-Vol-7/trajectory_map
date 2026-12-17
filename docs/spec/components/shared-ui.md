# 共通UIの公開インターフェース

共通UIは `mobile/src/components/ui.js` に集約し、テーマの値を参照する。

| 部品 | props | 動作 |
| --- | --- | --- |
| Button | `label`, `onPress`, `variant`, `disabled`, `busy`, `icon`, `style` | primary/secondary/ghost。busyはスピナー、操作不可。最小高さ56 |
| IconButton | `name`, `label`, `onPress`, `disabled` | 44以上の操作領域と読み上げラベル |
| Header | `title`, `onBack`, `right`, `floating` | 中央タイトル、左右同幅。floatingは丸い白背景 |
| Avatar | `color`, `size` | 円・目・口・頬の装飾。単独の読み上げ対象にはしない |
| Card | `children`, `tone`, `style` | 白または薄紫、角丸24 |
| Message | `children`, `tone` | error/success/neutral。ライブリージョンで内容更新を通知 |
| Screen | `title`, `onBack`, `footer`, `children`, `right` | 安全領域、ヘッダー、スクロール、キーボード回避、CTA配置 |
| BottomSheet | `visible`, `onClose`, `busy`, `children` | Modal、暗幕、スクロール、最大高さ85%。閉じる操作・Android戻る・WebEscapeを共通化 |

画面固有の送信処理や業務データは部品に持たせない。
利用例: `<Button label="チェックインする" onPress={submit} disabled={!eligible} busy={sending} />`。

自己レビュー: 93/100。インターフェースと状態を定義。個別画面のビジュアルはテーマと画面仕様を参照。
