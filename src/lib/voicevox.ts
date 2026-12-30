import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

export const DEFAULT_VOICEVOX_URL =
  process.env.VOICEVOX_URL || 'http://localhost:50121';

export const AUDIO_CACHE_DIR = path.join(process.cwd(), '.cache', 'audio');

export interface VoicevoxStyle {
  id: number;
  name: string;
}

export interface VoicevoxRawSpeaker {
  name: string;
  speaker_uuid: string;
  styles: VoicevoxStyle[];
}

export interface VoicevoxSpeakerOption {
  id: number;
  speakerName: string;
  styleName: string;
  /** UI表示・Markdown指定用の分かりやすいラベル（例: "No.7(アナウンス)"） */
  label: string;
}

/**
 * 読み方の辞書（環境変数 CODEMO_READINGS に置いた JSON。{ "表記": "読み" }）。
 * 字幕はそのままで、読み上げる文だけを置き換える。英数字の表記は、単語の一部には当てない。
 */
const readings: Record<string, string> = process.env.CODEMO_READINGS
  ? JSON.parse(readFileSync(process.env.CODEMO_READINGS, 'utf8'))
  : {};
const readingPattern = Object.keys(readings).length
  ? new RegExp(
      Object.keys(readings)
        .sort((a, b) => b.length - a.length)
        .map((word) => {
          const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          return `${/^[A-Za-z0-9]/.test(word) ? '(?<![A-Za-z0-9])' : ''}${escaped}${/[A-Za-z0-9]$/.test(word) ? '(?![A-Za-z0-9])' : ''}`;
        })
        .join('|'),
      'g',
    )
  : undefined;

export function toSpokenText(text: string): string {
  return readingPattern ? text.replace(readingPattern, (word) => readings[word] ?? word) : text;
}

/**
 * テキスト・話者ID・速度から安定したハッシュ値を生成する
 */
export function computeAudioHash(
  plainText: string,
  speakerId: number,
  speed: number,
): string {
  const normalizedSpeed = Number(speed).toFixed(2);
  const key = `${plainText}|${speakerId}|${normalizedSpeed}`;
  return crypto.createHash('sha256').update(key, 'utf8').digest('hex').slice(0, 20);
}

/**
 * RIFF/WAVE バイナリの fmt / data チャンクを解析し、正確な再生時間（秒）を返す
 */
export function parseWavDurationSec(buffer: Buffer): number {
  if (buffer.length < 44) {
    throw new Error('Invalid WAV buffer: too short');
  }
  const riff = buffer.toString('ascii', 0, 4);
  const wave = buffer.toString('ascii', 8, 12);
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new Error('Invalid WAV buffer: missing RIFF/WAVE header');
  }

  let byteRate = 0;
  let dataSize = 0;
  let offset = 12;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const chunkDataStart = offset + 8;

    if (chunkId === 'fmt ' && chunkDataStart + 16 <= buffer.length) {
      byteRate = buffer.readUInt32LE(chunkDataStart + 8);
    } else if (chunkId === 'data') {
      dataSize = Math.min(chunkSize, buffer.length - chunkDataStart);
      if (byteRate > 0) break;
    }

    // WAVチャンクは2バイト境界にパディングされる
    const nextOffset = chunkDataStart + chunkSize + (chunkSize % 2);
    if (nextOffset <= offset) break;
    offset = nextOffset;
  }

  if (byteRate <= 0 || dataSize <= 0) {
    throw new Error('Could not determine WAV duration from chunks');
  }

  return Math.round((dataSize / byteRate) * 1000) / 1000;
}

/**
 * VOICEVOX Engine / VOICEVOX Nemo Engine から話者一覧を取得してフラット化する
 */
export async function fetchVoicevoxSpeakers(
  baseUrl = DEFAULT_VOICEVOX_URL,
): Promise<VoicevoxSpeakerOption[]> {
  const normalizedUrl = baseUrl.replace(/\/+$/, '');
  const res = await fetch(`${normalizedUrl}/speakers`, {
    method: 'GET',
    signal: AbortSignal.timeout(4000),
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`VOICEVOX /speakers failed with HTTP ${res.status}`);
  }

  const rawSpeakers = (await res.json()) as VoicevoxRawSpeaker[];
  const options: VoicevoxSpeakerOption[] = [];

  for (const sp of rawSpeakers) {
    for (const style of sp.styles) {
      const label = style.name ? `${sp.name}(${style.name})` : sp.name;
      options.push({
        id: style.id,
        speakerName: sp.name,
        styleName: style.name,
        label,
      });
    }
  }

  return options;
}

function normalizeSpeakerToken(str: string): string {
  return str
    .replace(/^VOICEVOX\s+Nemo\s*[:：]\s*/i, '')
    .replace(/^VOICEVOX\s*[:：]\s*/i, '')
    .replace(/[（(]/g, '(')
    .replace(/[）)]/g, ')')
    .replace(/\s+/g, '')
    .toLowerCase();
}

/**
 * Markdown内の話者名（例: "VOICEVOX Nemo:女声1", "No.7(アナウンス)", "46"）を
 * 起動中エンジンの style ID に解決する
 */
export function resolveSpeakerOption(
  spec: string,
  speakers: VoicevoxSpeakerOption[],
): VoicevoxSpeakerOption | undefined {
  if (speakers.length === 0) return undefined;

  const trimmed = spec.trim();

  // 数値IDが直接指定された場合
  if (/^\d+$/.test(trimmed)) {
    const id = Number(trimmed);
    const byId = speakers.find((s) => s.id === id);
    if (byId) return byId;
  }

  const target = normalizeSpeakerToken(trimmed);

  // 1. ラベル完全一致（例: "No.7(アナウンス)"）
  const exactLabel = speakers.find(
    (s) => normalizeSpeakerToken(s.label) === target,
  );
  if (exactLabel) return exactLabel;

  // 2. キャラクター名 + スタイル名の両方を含む一致
  const parenMatch = target.match(/^(.+?)\((.+?)\)$/);
  if (parenMatch) {
    const [, namePart, stylePart] = parenMatch;
    const matched = speakers.find(
      (s) =>
        normalizeSpeakerToken(s.speakerName).includes(namePart) &&
        normalizeSpeakerToken(s.styleName).includes(stylePart),
    );
    if (matched) return matched;
  }

  // 3. キャラクター名完全一致（デフォルトスタイル優先）
  const exactName = speakers.find(
    (s) => normalizeSpeakerToken(s.speakerName) === target,
  );
  if (exactName) return exactName;

  // 4. 部分一致
  const partial = speakers.find(
    (s) =>
      normalizeSpeakerToken(s.label).includes(target) ||
      target.includes(normalizeSpeakerToken(s.speakerName)),
  );
  if (partial) return partial;

  // 見つからなければ先頭の話者にフォールバック
  return speakers[0];
}

export interface SynthesizeResult {
  audioHash: string;
  audioUrl: string;
  durationSec: number;
  cached: boolean;
  speakerId: number;
  resolvedSpeakerLabel: string;
}

/**
 * キャッシュを確認し、未生成なら VOICEVOX API でWAVを生成・保存して正確な再生時間を返す
 */
export async function synthesizeWithCache(params: {
  plainText: string;
  speakerId: number;
  resolvedSpeakerLabel: string;
  speed: number;
  baseUrl?: string;
}): Promise<SynthesizeResult> {
  const {
    plainText,
    speakerId,
    resolvedSpeakerLabel,
    speed,
    baseUrl = DEFAULT_VOICEVOX_URL,
  } = params;

  const effectiveSpeed = Math.max(0.5, Math.min(2.0, speed || 1.0));
  const spokenText = toSpokenText(plainText);
  const audioHash = computeAudioHash(spokenText, speakerId, effectiveSpeed);

  await fs.mkdir(AUDIO_CACHE_DIR, { recursive: true });
  const wavPath = path.join(AUDIO_CACHE_DIR, `${audioHash}.wav`);

  // キャッシュ照合
  try {
    const existing = await fs.readFile(wavPath);
    const durationSec = parseWavDurationSec(existing);
    return {
      audioHash,
      audioUrl: `/api/audio/${audioHash}`,
      durationSec,
      cached: true,
      speakerId,
      resolvedSpeakerLabel,
    };
  } catch {
    // キャッシュミス → VOICEVOX Engine で新規生成
  }

  const normalizedUrl = baseUrl.replace(/\/+$/, '');

  // 1. audio_query
  const queryUrl = new URL(`${normalizedUrl}/audio_query`);
  queryUrl.searchParams.set('text', spokenText);
  queryUrl.searchParams.set('speaker', String(speakerId));

  const queryRes = await fetch(queryUrl.toString(), {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
  });
  if (!queryRes.ok) {
    throw new Error(`VOICEVOX /audio_query failed (HTTP ${queryRes.status})`);
  }

  const audioQuery = (await queryRes.json()) as Record<string, unknown>;
  audioQuery.speedScale = effectiveSpeed;

  // 2. synthesis
  const synthUrl = new URL(`${normalizedUrl}/synthesis`);
  synthUrl.searchParams.set('speaker', String(speakerId));

  const synthRes = await fetch(synthUrl.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(audioQuery),
    signal: AbortSignal.timeout(30000),
  });
  if (!synthRes.ok) {
    throw new Error(`VOICEVOX /synthesis failed (HTTP ${synthRes.status})`);
  }

  const wavBuffer = Buffer.from(await synthRes.arrayBuffer());
  const durationSec = parseWavDurationSec(wavBuffer);

  await fs.writeFile(wavPath, wavBuffer);

  return {
    audioHash,
    audioUrl: `/api/audio/${audioHash}`,
    durationSec,
    cached: false,
    speakerId,
    resolvedSpeakerLabel,
  };
}
