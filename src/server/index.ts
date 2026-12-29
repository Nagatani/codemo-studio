import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { handleApiRequest } from './api.ts';

const PORT = Number(process.env.PORT || 3000);
const DIST_DIR = path.join(process.cwd(), 'dist');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2',
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
    if (url.pathname.startsWith('/api/')) {
      await handleApiRequest(req, res);
      return;
    }

    // 静的ファイル配信（dist/ 配下）
    const safeRelPath = path
      .normalize(url.pathname === '/' ? '/index.html' : url.pathname)
      .replace(/^(\.\.[/\\])+/, '');
    let targetPath = path.join(DIST_DIR, safeRelPath);

    try {
      const stat = await fs.stat(targetPath);
      if (stat.isDirectory()) {
        targetPath = path.join(targetPath, 'index.html');
      }
    } catch {
      // SPA フォールバック
      targetPath = path.join(DIST_DIR, 'index.html');
    }

    const content = await fs.readFile(targetPath);
    const ext = path.extname(targetPath).toLowerCase();
    res.statusCode = 200;
    res.setHeader(
      'Content-Type',
      MIME_TYPES[ext] ?? 'application/octet-stream',
    );
    res.end(content);
  } catch (err) {
    console.error('[CodemoStudio Server Error]', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Internal Server Error');
    }
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`CodemoStudio running at http://localhost:${PORT}`);
});
