# CodemoStudio ヘッドレス CLI 仕様書

このドキュメントは、ブラウザや Web UI を起動せずに、Markdown データから 1080p/30fps の MP4 解説動画および YouTube 概要欄テキストを自動生成する CLI（[src/cli/generate.ts](../src/cli/generate.ts)）の詳細仕様です。  
他の AI エージェント・バッチスクリプト・外部パイプラインから CodemoStudio を呼び出す際に参照してください。

---

## 1. 前提条件

- **Node.js**: v22 以上（推奨 v24 / v26、TypeScript ネイティブ実行対応）
- **依存インストール済み**: `npm install`（または `npm ci`）
- **音声エンジン**（`--skip-voice` を使わない場合）:
  - ローカルで VOICEVOX Nemo Engine（`http://localhost:50121`）または VOICEVOX Engine（`http://localhost:50021`）が起動していること。
  - 起動コマンド: `docker compose up -d`（または `npm run voice:up`）
- **Web サーバー不要**: CLI はレンダリング中のみローカルのエフェメラルポート（`127.0.0.1:0`）で一時アセットサーバーを自動起動・自動終了するため、`npm run dev` を別途起動しておく必要はありません。

---

## 2. コマンド書式

```bash
npm run generate -- [options]
# または直接実行
node src/cli/generate.ts [options]
```

---

## 3. オプション一覧

### 入力オプション（いずれか1つ必須）

| 短縮 | ロングオプション | 値 | 説明 |
|---|---|---|---|
| `-i` | `--input <path>` | ファイルパス または `-` | ローカルの Markdown ファイルを読み込む。`-` を指定すると標準入力（`stdin`）から読み込む |
| `-u` | `--url <url>` | `http://` / `https://` URL | 外部システムの HTTP/HTTPS エンドポイントから Markdown テキストを GET 取得する（タイムアウト 15 秒） |
| `-H` | `--header <K: V>` | ヘッダー文字列（複数指定可） | `--url` 使用時に付与する HTTP リクエストヘッダー（例: `-H "Authorization: Bearer <token>"`） |

### 出力オプション

| 短縮 | ロングオプション | デフォルト | 説明 |
|---|---|---|---|
| `-o` | `--output <path>` | `out/<タイトル>-<YYYYMMDDHHMMSS>.mp4` | 生成する MP4 ファイルの出力先パス（親ディレクトリは自動作成） |
| — | `--description-out <path>` | `<outputの拡張子除く>.description.txt` | YouTube 概要欄テキスト（タイトル・目次タイムスタンプ・音声クレジット）の出力先パス |
| — | `--no-description` | `false` | YouTube 概要欄テキストファイルを出力しない |
| — | `--meta-out <path>` | なし | 機械可読なメタデータ JSON（尺・チャプター・クレジット・出力パス等）を指定パスへ保存 |
| — | `--json` | `false` | 終了時の結果サマリーを構造化 JSON で `stdout` に出力（進行ログは `stderr` へ分離） |

### 音声・レンダリングオプション

| 短縮 | ロングオプション | デフォルト | 説明 |
|---|---|---|---|
| — | `--voicevox-url <url>` | `process.env.VOICEVOX_URL` または `http://localhost:50121` | 接続する VOICEVOX / VOICEVOX Nemo Engine のベース URL |
| — | `--skip-voice` | `false` | VOICEVOX への接続をスキップし、文字数ベースの推定尺（無音＋SE/BGM）で処理する |
| — | `--style <path>` | なし | 共通の設定ファイル。フロントマターと同じ `key: value` の行を書く。同じキーはフロントマターが優先（[見た目の設定](MARKDOWN_SPEC.md#21-見た目の設定)） |
| — | `--bgm <filename>` | フロントマターの `bgm` | フロントマターの `bgm` 設定を上書きする（`public/assets/bgm/<filename>` を参照） |
| — | `--dry-run` | `false` | MP4 レンダリングを実行せず、Markdown パース・チャプター/クレジット集計・（`--skip-voice` なしなら）VOICEVOX 合成＆キャッシュ確認のみを行う |
| `-h` | `--help` | `false` | ヘルプを表示して終了コード `0` で終了 |

### 読み方の辞書（環境変数 `CODEMO_READINGS`）

`{ "表記": "読み" }` 形式の JSON ファイルのパスを指定すると、読み上げる文だけを置き換えます。字幕は元の表記のままです。長い表記が優先され、英数字の表記は単語の一部には適用されません。サーバー（`npm start`）でも有効です。

```bash
echo '{ "println": "プリントライン", "javac": "ジャバシー" }' > readings.json
CODEMO_READINGS=./readings.json npm run generate -- --input script.md
```

---

## 4. 終了コード仕様

外部スクリプトやエージェントは終了コードで失敗箇所を判別できます。

| 終了コード | 意味 | 主な原因・対処 |
|---|---|---|
| `0` | 正常終了 | MP4 生成完了（または `--dry-run` / `--help` 正常完了） |
| `1` | 引数・入力エラー | 必須オプション不足、ファイル未存在、URL 取得失敗（HTTP 4xx/5xx） |
| `2` | Markdown パースエラー | シーンが 0 件など、有効な台本構造になっていない |
| `3` | VOICEVOX 連携エラー | エンジン未起動、接続タイムアウト、話者解決・合成失敗 |
| `4` | MP4 レンダリングエラー | Remotion バンドル／描画／エンコード失敗 |

---

## 5. `--json` / `--meta-out` 出力スキーマ

`--json` を指定すると、`stdout` には必ず**単一の有効な JSON オブジェクト**のみが出力されます（進捗ログは `stderr` へ出力されます）。

### 成功時（終了コード `0`）

```json
{
  "ok": true,
  "dryRun": false,
  "title": "Python入門：変数の基本を1分で理解しよう",
  "scenes": 4,
  "totalSec": 27.4,
  "totalFrames": 822,
  "chapters": [
    {
      "title": "1. 変数とは？",
      "startSec": 0,
      "timestamp": "00:00",
      "sceneIndex": 0
    }
  ],
  "credits": [
    "VOICEVOX Nemo"
  ],
  "bgmResolved": false,
  "voice": {
    "skipped": false,
    "cacheHits": 5,
    "generatedCount": 2
  },
  "outputPath": "/abs/path/to/out/video.mp4",
  "descriptionPath": "/abs/path/to/out/video.description.txt",
  "youtubeDescription": "Python入門：変数の基本を1分で理解しよう\n\n【目次】\n00:00 1. 変数とは？\n..."
}
```
> `--dry-run` 時は `dryRun: true` となり、`outputPath` / `descriptionPath` の代わりに `plannedOutputPath` / `plannedDescriptionPath` が返ります。

### 失敗時（終了コード `1` 〜 `4`）

```json
{
  "ok": false,
  "stage": "input | parse | voice | render",
  "error": "エラー詳細メッセージ"
}
```

---

## 6. 実行例・他エージェントからの推奨ワークフロー

### パターン A: Markdown ファイルを生成して事前検証 → 本番書き出し（推奨）

```bash
# 1. VOICEVOX を叩かずに Markdown 構文・チャプター・クレジットだけを高速検証
npm run generate -- --input ./lesson.md --dry-run --skip-voice --json

# 2. 問題なければ VOICEVOX Nemo で音声同期しつつ MP4 とメタデータを生成
npm run generate -- \
  --input ./lesson.md \
  --output ./out/lesson-01.mp4 \
  --meta-out ./out/lesson-01.meta.json \
  --json
```

### パターン B: 標準入力（パイプ）から直接生成

```bash
cat ./lesson.md | npm run generate -- --input - --output ./out/piped.mp4 --json
```

### パターン C: 外部システムの API / URL から Markdown を取得して生成

```bash
npm run generate -- \
  --url "https://cms.example.com/api/scripts/42.md" \
  --header "Authorization: Bearer ${API_TOKEN}" \
  --output ./out/script-42.mp4 \
  --json
```

---

## 7. キャッシュ・アセットの配置場所

| パス | 役割 |
|---|---|
| `.cache/audio/<sha256>.wav` | VOICEVOX 音声キャッシュ（`テキスト + 話者ID + 速度` が一致すれば API を叩かず再利用） |
| `.cache/se/<name>.wav` | ビルトイン SE の自動合成キャッシュ |
| `public/assets/bgm/<file>` | BGM ファイル（`.mp3`, `.wav`, `.ogg`, `.m4a`）の配置先 |
| `public/assets/se/<file>` | カスタム SE ファイルの配置先（同名ビルトインより優先） |
| `out/` | MP4 および `.description.txt` のデフォルト出力先 |
