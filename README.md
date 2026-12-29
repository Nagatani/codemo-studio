# CodemoStudio

プログラミング初心者向けのYouTube解説動画（16:9 / 1080p / 30fps）を、Markdownファイルから半自動で作成・編集できるローカル完結型Webアプリケーションです。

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

### 2. CodemoStudio を起動
```bash
npm install
npm run dev
```

ブラウザで `http://localhost:3000` を開き、ヘッダーの **「音声同期」** を押すと VOICEVOX Nemo（デフォルト: `男声2`）で音声生成・キャッシュ・タイムライン自動同期が行われます。
