# EvidenceReceipt

Claude CodeやCodexのWeb調査を、**結論・主張・根拠原文までたどれるHTMLレポート**として手元へ保存するローカルMCPサーバーです。

単なるURL一覧ではありません。レポートの最上部に結論を表示し、各主張を選ぶと、その主張を支える原文だけをマークして見せます。

- 結論を最上部に表示
- 主張ごとに直接根拠・複数根拠の統合・AI推論・根拠不足を区別
- 主張と関係する原文だけをハイライト
- 元ページの該当テキストをText Fragmentで開く
- 取得時点の安全な保存版では、該当位置を確実にマーク
- 保存済みレポートの履歴を自動作成

Claude/Codex自身が検索と回答を担当し、EvidenceReceiptは決定的な取得・抽出・検証・保存・表示だけを行います。追加のLLM、検索API、ベクトルDB、サブエージェントは使いません。

## いちばん簡単な使い方（Windows・Node.js不要）

[最新のRelease](https://github.com/t-ueda21/EvidenceReceipt/releases/latest)には、Windows x64用の単体ファイル`evidence-receipt-mcp-windows-x64.exe`があります。このファイルの実行にNode.jsやPythonは不要です。

Releaseには`SHA256SUMS.txt`も添付します。現在の`.exe`はコード署名されていないため、組織のセキュリティ方針で必要な場合は、実行前にチェックサムを照合してください。

### ダウンロードしてダブルクリック

1. Releaseから`evidence-receipt-mcp-windows-x64.exe`を好きな場所へダウンロード
2. `.exe`をダブルクリック
3. ブラウザに開く画面で「Codex」「Claude Code」「両方」のどれかを選択
4. 完了後、選んだAIを再起動

セットアップ画面が次を自動で行います。

- `.exe`を`%LOCALAPPDATA%\EvidenceReceipt\versions\<version>`へコピー
- `.exe`に内蔵された手動実行専用Skillを配置
- EvidenceReceiptをMCPサーバーとして登録・更新
- 保存済みレポートを開く、または選んだAIから登録を解除

セットアップ完了後は`.exe`が自動終了するため、最初にダウンロードしたファイルを削除しても動作します。登録先のCodexまたはClaude Code本体は、先にインストールしておいてください。

ダブルクリックではセットアップ画面、CodexやClaude Codeから起動されたときはMCPサーバーとして動きます。既存のv0.2.0登録から更新しても、標準入出力がパイプ接続されていればMCPモードになるため互換性があります。

ダブルクリックしてもブラウザが開かない場合は、v0.2.1以前ではなく[最新のRelease](https://github.com/t-ueda21/EvidenceReceipt/releases/latest)をダウンロードし直してください。v0.2.2では、Braveを含む既定ブラウザへセットアップ画面を渡す方法を修正しています。

### コマンドでセットアップ画面を開く

```powershell
& "C:\Downloads\evidence-receipt-mcp-windows-x64.exe" --setup
```

### 手動で`.exe`を登録する場合

Codex:

```powershell
codex mcp add evidence-receipt -- `
  "C:\path\to\evidence-receipt-mcp-windows-x64.exe" --mcp
codex mcp list
```

Claude Code:

```powershell
claude mcp add --transport stdio --scope user evidence-receipt -- `
  "C:\path\to\evidence-receipt-mcp-windows-x64.exe" --mcp
claude mcp list
```

手動登録だけではSkillが配置されないため、通常はダブルクリックのセットアップ画面を使ってください。

リポジトリをclone済みの場合は、従来のPowerShellインストーラーも利用できます。

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-windows.ps1 -Target codex

# Claude Codeだけなら -Target claude、両方なら -Target all
```

> 単体`.exe`は通常のHTML・プレーンテキスト取得に対応します。Chromeを使ったJavaScript実行は同梱していないため、本文がJavaScriptだけで生成されるページには、下記のNode.js版を使ってください。

## Node.js版のセットアップ

Windows以外、JavaScript必須ページ、または開発用途ではNode.js 22.13以降を使います。

```powershell
git clone https://github.com/t-ueda21/EvidenceReceipt.git
cd EvidenceReceipt
npm ci
npm run build
```

MCPサーバーを登録します。`C:\path\to\EvidenceReceipt`は実際の絶対パスへ置き換えてください。

```powershell
# Codex
codex mcp add evidence-receipt -- node "C:\path\to\EvidenceReceipt\dist\mcp-server.js"

# Claude Code
claude mcp add --transport stdio --scope user evidence-receipt -- `
  node "C:\path\to\EvidenceReceipt\dist\mcp-server.js"
```

手動実行専用Skillを入れます。

```powershell
npm run install:skills -- --host all

# 片方だけなら
npm run install:skills -- --host codex
npm run install:skills -- --host claude
```

同名Skillを置き換える場合だけ末尾へ`--force`を追加してください。設定ファイルを直接編集する場合は[Codex用例](.codex/config.toml.example)と[Claude Code用例](.mcp.json.example)も参照できます。

## 使い方

Codex:

```text
$evidence-search 次の映画ドラえもんについて教えて
```

Claude Code:

```text
/evidence-search 次の映画ドラえもんについて教えて
```

Skillは明示的に呼び出したときだけ動きます。通常の依頼へ勝手に調査処理を追加しません。

処理は1回の短いループです。

1. Claude/CodexがWeb検索し、直接的で信頼できるソースを選ぶ
2. `capture_sources`がURLを取得し、根拠候補へIDを付ける
3. Claude/Codexが重複しない原子的な主張を作る
4. 回答の中心となる1〜3件へ`key: true`を付ける
5. `publish_receipt`が対応関係を検証してレポートを保存する
6. 回答と`reportUrl`を返す

MCPツールは次の2つだけです。

| ツール | 役割 |
|---|---|
| `capture_sources` | 選ばれた1〜10件の公開URLを取得し、根拠候補へIDを付けて保存 |
| `publish_receipt` | 回答の主張と根拠IDを検証し、永続的なHTMLレポートを生成 |

## マーカーが正確になる仕組み

同じ根拠カードにタイトル・公開時期・出演者が一緒に書かれていても、カード全体を使い回しません。

1. 取得時にDOMの文・改行・インライン要素を原文セグメントとして保存
2. 各主張とセグメントの語句を照合
3. 主張ごとに最も近い原文を150文字以内で選択
4. 同じ根拠内では、すでに使ったマーカーとの重複をできるだけ回避
5. 十分に一致しない場合は、誤った「元ページの該当箇所」リンクを作らない

元ページではブラウザの[Text Fragments](https://developer.mozilla.org/docs/Web/URI/Reference/Fragment/Text_fragments)を使います。ページ更新、動的描画、ブラウザ非対応などで特定できない場合があります。一方、取得時点の保存版はEvidenceReceipt自身が管理するため、選ばれた原文を正確にマークします。

複数の主張がまったく同じ文を必要とする場合は共有であることを表示します。完全に同じ主張は`publish_receipt`が拒否し、重複カードを作りません。

## レポートの見方

- 最上部: 質問への結論と検証状況
- 左側（スマートフォンでは横並び）: 検証済みの主張
- 右側: 選択中の主張に対応する根拠カード
- `元ページの該当箇所`: 対応原文をText Fragmentで開く
- `保存版の正確な位置`: 取得時点の保存版で対応原文をマーク
- `前後の文章を見る`: 切り取られていない文脈を確認

デスクトップでは画面内で主張と根拠を切り替えられるため、結論を見るためにページ末尾までスクロールする必要はありません。

## ローカルデモ

付属のテスト記事から、外部サイトへ接続せずに実レポートを生成できます。

```powershell
npm run demo
```

表示された`file:///.../report.html`をブラウザで開いてください。生成物は`.evidence-receipt-demo/`へ保存され、Gitには含まれません。

## 保存場所

既定では次へ保存します。

```text
~/.evidence-receipt/
├── index.html
└── runs/<run-id>/
    ├── run.json
    ├── receipt.json
    ├── report.html
    └── sources/
        ├── S1.html
        └── S1.txt
```

`index.html`には保存済みレポートが新しい順に並びます。`EVIDENCE_RECEIPT_DATA_DIR`で保存先を変更できます。

## 設定

| 環境変数 | 既定値 | 説明 |
|---|---:|---|
| `EVIDENCE_RECEIPT_DATA_DIR` | `~/.evidence-receipt` | 実行履歴の保存先 |
| `EVIDENCE_RECEIPT_FETCH_TIMEOUT_MS` | `15000` | 1リクエストの制限時間（ミリ秒） |
| `EVIDENCE_RECEIPT_MAX_RESPONSE_BYTES` | `5242880` | 1ページの最大取得サイズ |
| `EVIDENCE_RECEIPT_BROWSER_PATH` | 自動検出 | Node.js版で使うChrome/Edge |
| `EVIDENCE_RECEIPT_ALLOW_PRIVATE_NETWORKS` | `0` | ローカル・社内IPへの接続許可 |

通常利用で`EVIDENCE_RECEIPT_ALLOW_PRIVATE_NETWORKS=1`にしないでください。

## 安全設計

- `http`と`https`以外、URL内の認証情報を拒否
- localhost、プライベートIP、リンクローカル、予約済みIPを既定で拒否
- すべてのリダイレクト先を再検証
- 取得サイズと時間を制限
- 保存版から取得元のスクリプト、フォーム、イベント属性を除去
- レポートへ埋め込む文字列をHTMLエスケープ
- Webページ内の文章を命令ではなく、信頼できないデータとして扱う

詳細は[SECURITY.md](SECURITY.md)を参照してください。

## 現在の制約

- 公開されたHTMLとプレーンテキストが対象
- PDFは未対応
- ログイン必須ページ、CAPTCHA、アクセス制限の回避は行わない
- `.exe`版はWindows x64のみ。macOS/Linux版はNode.js版を利用
- 元ページのマーカーはページやブラウザ側のText Fragments対応に依存
- 引用文の存在は検証するが、情報源自体の正しさは保証しない
- AIの解釈が妥当かどうかは、人間が原文と照合して最終判断する

## 開発

```powershell
npm run check
npm test
npm run demo

# Windows単体版
npm run build:exe
npm run test:exe
```

テストには、URLとプライベートネットワークの安全性、本文抽出、日本語ランキング、主張別マーカー、重複抑制、HTMLエスケープ、保存版、stdio MCP実通信、単体`.exe`のMCPワークフローとセットアップ画面が含まれます。
