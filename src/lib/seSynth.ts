import fs from 'node:fs/promises';
import path from 'node:path';

export const SE_CACHE_DIR = path.join(process.cwd(), '.cache', 'se');
export const PUBLIC_SE_DIR = path.join(process.cwd(), 'public', 'assets', 'se');
export const PUBLIC_BGM_DIR = path.join(process.cwd(), 'public', 'assets', 'bgm');

const SAMPLE_RATE = 24000;

/**
 * モノラル 16-bit PCM サンプル配列を RIFF/WAVE Buffer にエンコードする
 */
function encodeMonoWav(samples: Float32Array, sampleRate = SAMPLE_RATE): Buffer {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // byteRate
  buffer.writeUInt16LE(2, 32); // blockAlign
  buffer.writeUInt16LE(16, 34); // bitsPerSample
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  return buffer;
}

/**
 * 効果音名に応じたビルトイン波形を合成する（外部ファイル不要のフォールバック）
 */
function synthesizeBuiltinSeSamples(name: string): Float32Array {
  const key = name.toLowerCase().trim();

  if (key === 'pop' || key === 'blip' || key === 'tap') {
    const duration = 0.14;
    const len = Math.floor(SAMPLE_RATE * duration);
    const out = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.sin((Math.PI * i) / len) * Math.exp(-t * 18);
      const freq = 380 + 520 * (t / duration);
      out[i] = Math.sin(2 * Math.PI * freq * t) * env * 0.55;
    }
    return out;
  }

  if (key === 'tada' || key === 'fanfare' || key === 'success') {
    const duration = 0.65;
    const len = Math.floor(SAMPLE_RATE * duration);
    const out = new Float32Array(len);
    const notes = [
      { start: 0.0, freq: 523.25 }, // C5
      { start: 0.09, freq: 659.25 }, // E5
      { start: 0.18, freq: 783.99 }, // G5
      { start: 0.27, freq: 1046.5 }, // C6
    ];
    for (let i = 0; i < len; i++) {
      const t = i / SAMPLE_RATE;
      let sum = 0;
      for (const n of notes) {
        if (t >= n.start) {
          const dt = t - n.start;
          const env = Math.exp(-dt * 6.5) * Math.min(1, dt / 0.008);
          sum += Math.sin(2 * Math.PI * n.freq * dt) * env * 0.28;
        }
      }
      out[i] = sum;
    }
    return out;
  }

  if (key === 'click' || key === 'type') {
    const duration = 0.06;
    const len = Math.floor(SAMPLE_RATE * duration);
    const out = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.exp(-t * 85);
      out[i] =
        (Math.sin(2 * Math.PI * 1400 * t) * 0.5 +
          Math.sin(2 * Math.PI * 2600 * t) * 0.3) *
        env *
        0.5;
    }
    return out;
  }

  // デフォルト: chime / ding / bell（心地よい2音チャイム）
  const duration = 0.55;
  const len = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const env1 = Math.exp(-t * 7.5) * Math.min(1, t / 0.006);
    const tone1 = Math.sin(2 * Math.PI * 880 * t) * env1 * 0.36;
    let tone2 = 0;
    if (t >= 0.11) {
      const dt = t - 0.11;
      const env2 = Math.exp(-dt * 6.5) * Math.min(1, dt / 0.006);
      tone2 = Math.sin(2 * Math.PI * 1318.51 * dt) * env2 * 0.34;
    }
    out[i] = tone1 + tone2;
  }
  return out;
}

const SAFE_NAME = /^[a-zA-Z0-9._-]+$/;

/**
 * SE音声ファイルを解決する。
 * 1. public/assets/se/<name>(.wav|.mp3) があればそれを返す
 * 2. なければビルトイン合成WAVを .cache/se/<name>.wav に生成して返す
 */
export async function resolveSeAudioFile(
  rawName: string,
): Promise<{ buffer: Buffer; contentType: string }> {
  const name = rawName.trim();
  if (!SAFE_NAME.test(name)) {
    throw new Error('Invalid SE name');
  }

  // 1. ユーザー配置アセットを優先
  const candidates = name.includes('.')
    ? [name]
    : [`${name}.wav`, `${name}.mp3`, `${name}.ogg`];

  for (const candidate of candidates) {
    const userPath = path.join(PUBLIC_SE_DIR, candidate);
    try {
      const buffer = await fs.readFile(userPath);
      const ext = path.extname(candidate).toLowerCase();
      const contentType =
        ext === '.mp3'
          ? 'audio/mpeg'
          : ext === '.ogg'
            ? 'audio/ogg'
            : 'audio/wav';
      return { buffer, contentType };
    } catch {
      // continue
    }
  }

  // 2. キャッシュ済みビルトインSEを確認、なければ合成
  const baseName = name.replace(/\.[^.]+$/, '');
  await fs.mkdir(SE_CACHE_DIR, { recursive: true });
  const cachePath = path.join(SE_CACHE_DIR, `${baseName}.wav`);
  try {
    const cached = await fs.readFile(cachePath);
    return { buffer: cached, contentType: 'audio/wav' };
  } catch {
    const samples = synthesizeBuiltinSeSamples(baseName);
    const wav = encodeMonoWav(samples);
    await fs.writeFile(cachePath, wav);
    return { buffer: wav, contentType: 'audio/wav' };
  }
}

/**
 * public/assets/bgm/ に置かれたBGMファイル一覧を返す
 */
export async function listBgmFiles(): Promise<string[]> {
  try {
    const entries = await fs.readdir(PUBLIC_BGM_DIR);
    return entries
      .filter((f) => /\.(mp3|wav|ogg|m4a)$/i.test(f))
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

/**
 * BGMファイルを読み込む（存在しない場合は null）
 */
export async function readBgmFile(
  fileName: string,
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!SAFE_NAME.test(fileName)) return null;
  const target = path.join(PUBLIC_BGM_DIR, fileName);
  try {
    const buffer = await fs.readFile(target);
    const ext = path.extname(fileName).toLowerCase();
    const contentType =
      ext === '.mp3'
        ? 'audio/mpeg'
        : ext === '.ogg'
          ? 'audio/ogg'
          : ext === '.m4a'
            ? 'audio/mp4'
            : 'audio/wav';
    return { buffer, contentType };
  } catch {
    return null;
  }
}
