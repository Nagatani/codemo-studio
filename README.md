# CodemoStudio

プログラミング初心者向けのYouTube解説動画（16:9 / 1080p / 30fps）を、Markdownファイルから半自動で作成・編集できるローカル完結型Webアプリケーション＆ヘッドレスCLIです。

## ドキュメント（他エージェント・外部連携向け仕様）

- **[Markdown 記法仕様書](docs/MARKDOWN_SPEC.md)** — フロントマター、レイアウト、コードハイライト、字幕、話者・演出タグの完全仕様
- **[ヘッドレス CLI 仕様書](docs/CLI_SPEC.md)** — 外部ファイル／標準入力／URL からの自動動画生成 CLI のオプション・終了コード・JSON スキーマ

## 起動方法

### 1. VOICEVOX Nemo Engine を Docker Compose で起動（デフォルト話者: 男声2）
```bash
docker compose up -d
# または
npm run voice:up
```

起動確認：
```bash
curl -s http://127.0.0.1:50121/speakers | head -c 200
```

停止するとき：
```bash
docker compose down
# または
npm run voice:down
```

### 2. Web スタジオ（エディタ＋リアルタイムプレビュー）を起動
```bash
npm install
npm run dev
```

ブラウザで `http://localhost:3000` を開き、ヘッダーの **「音声同期」** を押すと VOICEVOX Nemo（デフォルト: `男声2`）で音声生成・キャッシュ・タイムライン自動同期が行われます。

### 3. ヘッドレス CLI で動画を自動生成
```bash
# 事前検証（ドライラン）
npm run generate -- --input ./script.md --dry-run --skip-voice --json

# 音声合成＋1080p MP4＆YouTube概要欄を一括生成
npm run generate -- --input ./script.md --output ./out/video.mp4 --json
```
