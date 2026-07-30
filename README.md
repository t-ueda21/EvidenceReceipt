# EvidenceReceipt

Claude CodeまたはCodexのWeb検索結果を、**AI回答の各主張と根拠原文を直接照合できるHTMLレポート**として保存するローカルMCPサーバーです。

URLだけを並べるのではなく、回答の主張を選ぶと次を同じ画面で確認できます。

- 根拠として使った原文
- 原文の前後
- 元ページの該当箇所
- 取得時点の安全な本文スナップショット
- 保存済みレポートの履歴一覧
- 直接根拠・複数根拠の統合・AIの推論・根拠不足の区分

## 仕組み

```mermaid
flowchart TD
    A["Claude Code / Codex"] -->|"標準Web検索"| B["検索結果のURL"]
    A -->|"MCP stdio"| C["EvidenceReceipt"]
    B --> C
    C --> D["根拠ID付き抜粋"]
    C --> E["HTMLレポートと保存版"]
```

Claude/Codex自身が検索と回答を担当します。EvidenceReceiptは追加のLLMやサブエージェントを起動せず、取得・抽出・保存・検証・HTML生成だけを行います。

MCPツールは2つだけです。

| ツール | 役割 |
|---|---|
| `capture_sources` | Web検索で選んだ1〜10件のURLを取得し、根拠候補へIDを付けて保存 |
| `publish_receipt` | 回答の主張と根拠IDを検証し、永続的なHTMLレポートを生成 |

## 必要環境

- Node.js 22.13以降
- Claude CodeまたはCodex
- 各ホストで利用可能なWeb検索
- JavaScript必須ページも取得する場合は、ローカルのChromeまたはEdge

検索APIキーとLLM APIキーは不要です。

## セットアップ

### 1. インストールとビルド

```powershell
git clone https://github.com/t-ueda21/EvidenceReceipt.git
cd EvidenceReceipt
npm ci
npm run build
```

以降のコマンドでは、`C:\path\to\EvidenceReceipt`を実際にクローンした絶対パスへ置き換えてください。

### 2. MCPサーバーをCodexへ登録

```powershell
codex mcp add evidence-receipt -- node "C:\path\to\EvidenceReceipt\dist\mcp-server.js"
codex mcp list
```

設定ファイルを直接使う場合は、[`.codex/config.toml.example`](.codex/config.toml.example)を参考にしてください。

### 3. MCPサーバーをClaude Codeへ登録

```powershell
claude mcp add --transport stdio --scope user evidence-receipt -- node "C:\path\to\EvidenceReceipt\dist\mcp-server.js"
claude mcp list
```

プロジェクト単位で設定する場合は、[`.mcp.json.example`](.mcp.json.example)を参考にしてください。

### 4. 手動実行専用Skillを入れる

両方へ入れる場合:

```powershell
npm run install:skills -- --host all
```

片方だけの場合:

```powershell
npm run install:skills -- --host codex
npm run install:skills -- --host claude
```

同名Skillを意図的に置き換える場合だけ、末尾へ`--force`を追加してください。

## 使い方

Codex:

```text
$evidence-search Claude CodeとCodexのMCP対応を比較して
```

Claude Code:

```text
/evidence-search Claude CodeとCodexのMCP対応を比較して
```

Skillは明示的に呼び出したときだけ動きます。通常のコーディング依頼ではWeb検索やEvidenceReceiptを起動しません。

処理は次の1ループです。

1. ホストのWeb検索を1回実行
2. 直接的で信頼できるソースを3〜5件選択
3. `capture_sources`を1回実行
4. 根拠IDを使って回答を主張単位で作成
5. `publish_receipt`を1回実行
6. 回答と`reportUrl`を返す

## ローカルデモ

外部Webサイトへ接続せず、付属のテスト記事から実際のHTMLレポートを生成できます。

```powershell
npm run demo
```

表示された`file:///.../report.html`をブラウザで開いてください。生成物は`.evidence-receipt-demo/`へ保存され、Gitには含まれません。

## CLIで直接確認する

MCPを使わずに取得処理だけ確認できます。

```powershell
node dist/cli.js capture `
  --question "このページは何を説明している？" `
  --url "https://example.com/article"
```

返された`runId`と根拠IDを使い、`examples/claims.example.json`を編集してレポート化します。

```powershell
node dist/cli.js publish `
  --run-id "取得したrunId" `
  --claims "examples/claims.example.json" `
  --title "調査結果"
```

## 保存場所

既定では次へ保存します。

```text
~/.evidence-receipt/runs/<run-id>/
├── run.json
├── receipt.json
├── report.html
└── sources/
    ├── S1.html
    └── S1.txt
```

`~/.evidence-receipt/index.html`には、保存済みレポートが新しい順に並びます。`publish_receipt`は個別の`reportUrl`と履歴の`historyUrl`を返します。

`EVIDENCE_RECEIPT_DATA_DIR`で変更できます。

## 設定

| 環境変数 | 既定値 | 説明 |
|---|---:|---|
| `EVIDENCE_RECEIPT_DATA_DIR` | `~/.evidence-receipt` | 実行履歴の保存先 |
| `EVIDENCE_RECEIPT_FETCH_TIMEOUT_MS` | `15000` | 1リクエストの制限時間 |
| `EVIDENCE_RECEIPT_MAX_RESPONSE_BYTES` | `5242880` | 1ページの最大取得サイズ |
| `EVIDENCE_RECEIPT_BROWSER_PATH` | 自動検出 | JavaScriptページ用Chrome/Edge |
| `EVIDENCE_RECEIPT_ALLOW_PRIVATE_NETWORKS` | `0` | ローカル・社内IPへの接続許可 |

通常利用で`EVIDENCE_RECEIPT_ALLOW_PRIVATE_NETWORKS=1`にしないでください。

## 高速化の方針

- Skillは各ホスト1個、明示実行専用
- MCPツールは2個だけ
- 検索は通常1回
- 取得は最大4ページずつ並列
- 既定の根拠候補は8件
- ページ全文ではなく関連段落だけをモデルへ返す
- 追加LLM、ベクトルDB、サブエージェントは使用しない

## 安全設計

- `http`と`https`以外を拒否
- URL内の認証情報を拒否
- localhost、プライベートIP、リンクローカル、予約済みIPを既定で拒否
- リダイレクト先も毎回再検証
- 取得サイズと時間を制限
- 保存版からスクリプトとフォームを除外
- レポートへ埋め込む文字列をHTMLエスケープ
- Webページ内の文章を命令ではなく、信頼できないデータとして扱う

詳細は[SECURITY.md](SECURITY.md)を参照してください。

## 現在の制約

- 公開されたHTMLとプレーンテキストが対象
- PDFは未対応
- ログイン必須ページ、CAPTCHA、アクセス制限の回避は行わない
- Text Fragmentsに対応しないページでは、保存版の段落へ移動
- 引用文の存在は検証するが、情報源自体の正しさは保証しない
- AIの解釈が原文から妥当かどうかは、人間がレポート上で判断する

## 開発

```powershell
npm run check
npm test
npm run demo
```

テストには、URL安全性、本文抽出、日本語の根拠ランキング、保存、レポート生成、stdio経由のMCP実通信が含まれます。
