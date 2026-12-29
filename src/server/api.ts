import fs from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import {
  listBgmFiles,
  readBgmFile,
  resolveSeAudioFile,
} from '../lib/seSynth.ts';
import {
  AUDIO_CACHE_DIR,
  DEFAULT_VOICEVOX_URL,
  fetchVoicevoxSpeakers,
  resolveSpeakerOption,
  synthesizeWithCache,
  type VoicevoxSpeakerOption,
} from '../lib/voicevox.ts';
import { getRenderJob, startRenderJob } from './render.ts';

const HASH_PATTERN = /^[a-f0-9]{16,32}$/;

interface SynthesizeItemRequest {
  id: string;
  plainText: string;
  speaker: string;
  speakerId?: number;
  speed: number;
}

interface SynthesizeRequestBody {
  baseUrl?: string;
  items: SynthesizeItemRequest[];
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function sanitizeLocalBaseUrl(input?: string | null): string {
  if (!input) return DEFAULT_VOICEVOX_URL;
  try {
    const parsed = new URL(input);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return parsed.origin;
    }
  } catch {
    // fallback
  }
  return DEFAULT_VOICEVOX_URL;
}

async function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return JSON.parse(raw) as T;
}

async function handleGetSpeakers(url: URL, res: ServerResponse): Promise<void> {
  const baseUrl = sanitizeLocalBaseUrl(url.searchParams.get('baseUrl'));
  try {
    const speakers = await fetchVoicevoxSpeakers(baseUrl);
    sendJson(res, 200, { available: true, baseUrl, speakers });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'VOICEVOX Engineに接続できません';
    sendJson(res, 200, {
      available: false,
      baseUrl,
      speakers: [],
      error: message,
    });
  }
}

async function handleSynthesize(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  let body: SynthesizeRequestBody;
  try {
    body = await readJsonBody<SynthesizeRequestBody>(req);
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON request body' });
    return;
  }

  if (!Array.isArray(body.items) || body.items.length === 0) {
    sendJson(res, 400, { error: 'items must be a non-empty array' });
    return;
  }

  const baseUrl = sanitizeLocalBaseUrl(body.baseUrl);

  let speakers: VoicevoxSpeakerOption[];
  try {
    speakers = await fetchVoicevoxSpeakers(baseUrl);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'VOICEVOX Engineに接続できません';
    sendJson(res, 503, {
      available: false,
      baseUrl,
      error: `VOICEVOX Engine (${baseUrl}) に接続できません。エンジンが起動しているか確認してください。(${message})`,
    });
    return;
  }

  if (speakers.length === 0) {
    sendJson(res, 503, {
      available: false,
      baseUrl,
      error: '利用可能な話者が見つかりませんでした。',
    });
    return;
  }

  const results: Array<{
    id: string;
    audioHash: string;
    audioUrl: string;
    durationSec: number;
    cached: boolean;
    speakerId: number;
    resolvedSpeakerLabel: string;
  }> = [];

  let cacheHits = 0;
  let generatedCount = 0;

  try {
    for (const item of body.items) {
      const text = item.plainText?.trim();
      if (!text) continue;

      const resolved =
        item.speakerId !== undefined
          ? speakers.find((s) => s.id === item.speakerId) ??
            resolveSpeakerOption(item.speaker, speakers)
          : resolveSpeakerOption(item.speaker, speakers);

      if (!resolved) continue;

      const synth = await synthesizeWithCache({
        plainText: text,
        speakerId: resolved.id,
        resolvedSpeakerLabel: resolved.label,
        speed: item.speed || 1.0,
        baseUrl,
      });

      if (synth.cached) cacheHits++;
      else generatedCount++;

      results.push({ id: item.id, ...synth });
    }

    sendJson(res, 200, {
      available: true,
      baseUrl,
      cacheHits,
      generatedCount,
      results,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : '音声生成中にエラーが発生しました';
    sendJson(res, 500, { available: true, baseUrl, error: message });
  }
}

function sendBufferWithRange(
  fileBuffer: Buffer,
  contentType: string,
  req: IncomingMessage,
  res: ServerResponse,
  extraHeaders: Record<string, string> = {},
): void {
  const totalSize = fileBuffer.length;
  const rangeHeader = req.headers.range;

  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }

  if (rangeHeader) {
    const match = rangeHeader.match(/bytes=(\d+)-(\d*)/);
    if (match) {
      const start = Number(match[1]);
      const end = match[2]
        ? Math.min(Number(match[2]), totalSize - 1)
        : totalSize - 1;
      if (start >= totalSize || start > end) {
        res.statusCode = 416;
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        res.end();
        return;
      }
      const chunk = fileBuffer.subarray(start, end + 1);
      res.statusCode = 206;
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Length', String(chunk.length));
      res.end(chunk);
      return;
    }
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', contentType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Length', String(totalSize));
  res.end(fileBuffer);
}

async function handleGetAudio(
  hash: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (!HASH_PATTERN.test(hash)) {
    sendJson(res, 400, { error: 'Invalid audio hash' });
    return;
  }

  const filePath = path.join(AUDIO_CACHE_DIR, `${hash}.wav`);
  let fileBuffer: Buffer;
  try {
    fileBuffer = await fs.readFile(filePath);
  } catch {
    sendJson(res, 404, { error: 'Audio file not found' });
    return;
  }

  sendBufferWithRange(fileBuffer, 'audio/wav', req, res, {
    'Cache-Control': 'public, max-age=31536000, immutable',
  });
}

async function handleGetSe(
  rawName: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    const decoded = decodeURIComponent(rawName);
    const { buffer, contentType } = await resolveSeAudioFile(decoded);
    sendBufferWithRange(buffer, contentType, req, res, {
      'Cache-Control': 'public, max-age=3600',
    });
  } catch {
    sendJson(res, 400, { error: 'Invalid SE name' });
  }
}

async function handleGetBgm(
  rawName: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const decoded = decodeURIComponent(rawName);
  const file = await readBgmFile(decoded);
  if (!file) {
    sendJson(res, 404, { error: 'BGM file not found in public/assets/bgm/' });
    return;
  }
  sendBufferWithRange(file.buffer, file.contentType, req, res, {
    'Cache-Control': 'public, max-age=3600',
  });
}

async function handleStartRender(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  let body: { title?: string; inputProps?: Record<string, unknown> };
  try {
    body = await readJsonBody<{
      title?: string;
      inputProps?: Record<string, unknown>;
    }>(req);
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON request body' });
    return;
  }

  if (!body.inputProps) {
    sendJson(res, 400, { error: 'inputProps is required' });
    return;
  }

  const host = req.headers.host || '127.0.0.1:3000';
  const origin = `http://${host}`;

  const job = await startRenderJob({
    title: body.title || 'codemo-video',
    inputProps: body.inputProps,
    origin,
  });

  sendJson(res, 202, job);
}

async function handleDownloadRender(
  jobId: string,
  res: ServerResponse,
): Promise<void> {
  const job = getRenderJob(jobId);
  if (!job || job.status !== 'done') {
    sendJson(res, 404, { error: 'Rendered MP4 not found' });
    return;
  }

  try {
    const buffer = await fs.readFile(job.outputPath);
    const encodedName = encodeURIComponent(job.fileName);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="codemo-video.mp4"; filename*=UTF-8''${encodedName}`,
    );
    res.end(buffer);
  } catch {
    sendJson(res, 404, { error: 'Output file missing on disk' });
  }
}

/**
 * Vite 開発ミドルウェアと本番 Node HTTP サーバーで共有する API ルーター
 */
export async function handleApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<boolean> {
  const method = req.method ?? 'GET';
  const url = new URL(req.url ?? '/', 'http://localhost');
  const pathname = url.pathname;

  if (method === 'GET' && pathname === '/api/voicevox/speakers') {
    await handleGetSpeakers(url, res);
    return true;
  }

  if (method === 'POST' && pathname === '/api/voicevox/synthesize') {
    await handleSynthesize(req, res);
    return true;
  }

  const audioMatch = pathname.match(/^\/api\/audio\/([^/]+)$/);
  if (method === 'GET' && audioMatch) {
    await handleGetAudio(audioMatch[1], req, res);
    return true;
  }

  const seMatch = pathname.match(/^\/api\/assets\/se\/([^/]+)$/);
  if (method === 'GET' && seMatch) {
    await handleGetSe(seMatch[1], req, res);
    return true;
  }

  if (method === 'GET' && pathname === '/api/assets/bgm') {
    const files = await listBgmFiles();
    sendJson(res, 200, { files });
    return true;
  }

  const bgmMatch = pathname.match(/^\/api\/assets\/bgm\/([^/]+)$/);
  if (method === 'GET' && bgmMatch) {
    await handleGetBgm(bgmMatch[1], req, res);
    return true;
  }

  if (method === 'POST' && pathname === '/api/render') {
    await handleStartRender(req, res);
    return true;
  }

  const renderDownloadMatch = pathname.match(/^\/api\/render\/([a-f0-9]+)\/download$/);
  if (method === 'GET' && renderDownloadMatch) {
    await handleDownloadRender(renderDownloadMatch[1], res);
    return true;
  }

  const renderStatusMatch = pathname.match(/^\/api\/render\/([a-f0-9]+)$/);
  if (method === 'GET' && renderStatusMatch) {
    const job = getRenderJob(renderStatusMatch[1]);
    if (!job) {
      sendJson(res, 404, { error: 'Render job not found' });
      return true;
    }
    sendJson(res, 200, job);
    return true;
  }

  sendJson(res, 404, { error: 'Not Found' });
  return true;
}
