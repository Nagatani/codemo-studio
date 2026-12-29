import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export const OUT_DIR = path.join(process.cwd(), 'out');
export const RENDER_CACHE_DIR = path.join(process.cwd(), '.cache', 'render');

export interface RenderJob {
  id: string;
  status: 'queued' | 'rendering' | 'done' | 'error';
  progress: number;
  stage: string;
  fileName: string;
  outputPath: string;
  downloadUrl?: string;
  error?: string;
  createdAt: number;
  finishedAt?: number;
}

const jobs = new Map<string, RenderJob>();

function sanitizeFileName(title: string): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 48)
    .replace(/^_+|_+$/g, '');
  return cleaned || 'codemo-video';
}

export function getRenderJob(jobId: string): RenderJob | undefined {
  return jobs.get(jobId);
}

/**
 * Remotion CLI を子プロセスで起動して MP4 を書き出す
 */
export async function startRenderJob(params: {
  title: string;
  inputProps: Record<string, unknown>;
  origin: string;
}): Promise<RenderJob> {
  const id = crypto.randomBytes(8).toString('hex');
  const timestamp = new Date()
    .toISOString()
    .replace(/[-:T]/g, '')
    .slice(0, 14);
  const fileName = `${sanitizeFileName(params.title)}-${timestamp}.mp4`;
  const outputPath = path.join(OUT_DIR, fileName);

  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.mkdir(RENDER_CACHE_DIR, { recursive: true });

  const propsPath = path.join(RENDER_CACHE_DIR, `props-${id}.json`);
  const mergedProps = {
    ...params.inputProps,
    assetBaseUrl: params.origin,
  };
  await fs.writeFile(propsPath, JSON.stringify(mergedProps), 'utf8');

  const job: RenderJob = {
    id,
    status: 'rendering',
    progress: 2,
    stage: 'バンドルを準備中...',
    fileName,
    outputPath,
    createdAt: Date.now(),
  };
  jobs.set(id, job);

  const localRemotionBin = path.join(
    process.cwd(),
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'remotion.cmd' : 'remotion',
  );

  let command = localRemotionBin;
  let args = [
    'render',
    'src/remotion/index.ts',
    'CodemoVideo',
    outputPath,
    '--props',
    propsPath,
    '--codec',
    'h264',
    '--overwrite',
  ];

  try {
    await fs.access(localRemotionBin);
  } catch {
    command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    args = ['--yes', '@remotion/cli', ...args];
  }

  const child = spawn(command, args, {
    cwd: process.cwd(),
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const tailLogs: string[] = [];

  const handleLogChunk = (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      tailLogs.push(trimmed);
      if (tailLogs.length > 30) tailLogs.shift();

      if (/bundl/i.test(trimmed)) {
        job.stage = 'コンポジションをバンドル中...';
        job.progress = Math.max(job.progress, 10);
      }

      // 例: "Rendered 45/300" or "45%"
      const renderedMatch = trimmed.match(/Rendered\s+(\d+)\s*\/\s*(\d+)/i);
      if (renderedMatch) {
        const done = Number(renderedMatch[1]);
        const total = Math.max(1, Number(renderedMatch[2]));
        job.stage = `フレーム描画中 (${done}/${total})`;
        job.progress = Math.min(92, Math.max(job.progress, 15 + Math.round((done / total) * 77)));
      } else {
        const pctMatch = trimmed.match(/(\d{1,3})%/);
        if (pctMatch) {
          const pct = Number(pctMatch[1]);
          if (pct >= 0 && pct <= 100) {
            if (/encod|stitch/i.test(trimmed)) {
              job.stage = 'MP4エンコード中...';
              job.progress = Math.min(98, Math.max(job.progress, 90 + Math.round(pct * 0.08)));
            } else {
              job.progress = Math.min(95, Math.max(job.progress, pct));
            }
          }
        }
      }
    }
  };

  child.stdout.on('data', handleLogChunk);
  child.stderr.on('data', handleLogChunk);

  child.on('error', (err) => {
    job.status = 'error';
    job.error = err.message;
    job.finishedAt = Date.now();
    void fs.unlink(propsPath).catch(() => {});
  });

  child.on('close', (code) => {
    void fs.unlink(propsPath).catch(() => {});
    job.finishedAt = Date.now();
    if (code === 0) {
      job.status = 'done';
      job.progress = 100;
      job.stage = '書き出し完了';
      job.downloadUrl = `/api/render/${id}/download`;
    } else {
      job.status = 'error';
      job.stage = '書き出し失敗';
      job.error =
        tailLogs.slice(-5).join('\n') ||
        `Remotion render exited with code ${code}`;
    }
  });

  return job;
}
