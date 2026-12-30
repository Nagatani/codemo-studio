import {
  VIDEO_FPS,
  type ChapterEntry,
  type CodeBlockData,
  type ParsedProject,
  type ParsedScene,
  type ProjectConfig,
  type SceneLayout,
  type SceneTimingOverride,
  type SubtitleSegment,
  type SyncedAudioEntry,
  type TimelineItem,
} from './types.ts';
import { applyStyleKey, DEFAULT_STYLE } from './style.ts';

const DEFAULT_CONFIG: ProjectConfig = {
  title: '無題の動画',
  default_speaker: 'VOICEVOX Nemo:女声1',
  default_speed: 1.0,
  bgm: undefined,
  bgm_volume: 0.15,
  show_ending_credit: true,
  style: DEFAULT_STYLE,
};

const ENDING_CREDIT_SEC = 3.0;
const MIN_EMPTY_SCENE_SEC = 2.0;

/**
 * 先頭の YAML フロントマター（--- ... ---）を切り出してパースする
 */
function parseFrontmatter(
  markdown: string,
  defaults: string,
  warnings: string[],
): {
  config: ProjectConfig;
  body: string;
} {
  const config: ProjectConfig = { ...DEFAULT_CONFIG, style: { ...DEFAULT_STYLE } };
  applySettings(config, defaults.replace(/\r\n/g, '\n'), warnings);
  const normalized = markdown.replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) {
    return { config, body: normalized };
  }

  applySettings(config, match[1], warnings);
  return { config, body: match[2] };
}

/** `key: value` の行を順に読み、設定に反映する */
function applySettings(config: ProjectConfig, yaml: string, warnings: string[]): void {
  for (const rawLine of yaml.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;

    const key = line.slice(0, colonIdx).trim();
    let value = line.slice(colonIdx + 1).trim();

    // クォート除去
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    switch (key) {
      case 'title':
        config.title = value || DEFAULT_CONFIG.title;
        break;
      case 'default_speaker':
        config.default_speaker = value || DEFAULT_CONFIG.default_speaker;
        break;
      case 'default_speed': {
        const num = Number(value);
        if (!Number.isNaN(num) && num > 0) config.default_speed = num;
        break;
      }
      case 'bgm':
        config.bgm = value || undefined;
        break;
      case 'bgm_volume': {
        const num = Number(value);
        if (!Number.isNaN(num) && num >= 0 && num <= 1) config.bgm_volume = num;
        break;
      }
      case 'show_ending_credit':
        config.show_ending_credit = value.toLowerCase() === 'true';
        break;
      default:
        applyStyleKey(config.style, key, value, warnings);
    }
  }
}

/**
 * `{1}`, `{1-2}`, `{1,3-5}` 形式の行番号指定をパース
 */
export function parseHighlightLines(spec?: string): number[] {
  if (!spec) return [];
  const cleaned = spec.replace(/[{}]/g, '').trim();
  if (!cleaned) return [];

  const result = new Set<number>();
  for (const part of cleaned.split(',')) {
    const trimmed = part.trim();
    const rangeMatch = trimmed.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      for (let i = Math.min(start, end); i <= Math.max(start, end); i++) {
        result.add(i);
      }
    } else if (/^\d+$/.test(trimmed)) {
      result.add(Number(trimmed));
    }
  }
  return Array.from(result).sort((a, b) => a - b);
}

/**
 * ナレーション行の **太字** と `インラインコード` をセグメント配列に分解
 */
export function parseSubtitleSegments(text: string): {
  segments: SubtitleSegment[];
  plainText: string;
} {
  const segments: SubtitleSegment[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        text: text.slice(lastIndex, match.index),
        kind: 'normal',
      });
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      segments.push({ text: token.slice(2, -2), kind: 'bold' });
    } else if (token.startsWith('`') && token.endsWith('`')) {
      segments.push({ text: token.slice(1, -1), kind: 'code' });
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex), kind: 'normal' });
  }

  const plainText = segments.map((s) => s.text).join('');
  return { segments, plainText };
}

/**
 * 文字数ベースで仮の読み上げ秒数を推定する（MVP用）
 */
export function estimateDialogueDurationSec(
  plainText: string,
  speed: number,
): number {
  const effectiveSpeed = Math.max(0.5, Math.min(2.5, speed || 1.0));
  // 日本語の自然な読み上げ速度の目安（1.0倍速で約6.8文字/秒 + 句読点の余韻）
  const charCount = plainText.replace(/\s+/g, '').length;
  const punctuationBonus = (plainText.match(/[、。！？,.!?]/g)?.length ?? 0) * 0.12;
  const raw = charCount / (6.8 * effectiveSpeed) + punctuationBonus + 0.35;
  return Math.max(1.1, Math.round(raw * 100) / 100);
}

/**
 * 話者表記をクレジット形式に整形する
 * 例: "VOICEVOX Nemo:女声1" -> "VOICEVOX Nemo"
 * 例: "No.7(アナウンス)" -> "VOICEVOX:No.7"
 */
export function formatSpeakerCredit(speaker: string): string {
  const trimmed = speaker.trim();
  if (!trimmed) return '';
  if (/^VOICEVOX\s+Nemo/i.test(trimmed)) {
    return 'VOICEVOX Nemo';
  }
  if (/^VOICEVOX:/i.test(trimmed)) {
    return trimmed.replace(/\([^)]*\)/g, '').trim();
  }
  // 括弧内のスタイル名（例: (アナウンス)）を取り除く
  const baseName = trimmed.replace(/[（(][^）)]*[）)]/g, '').trim();
  return `VOICEVOX:${baseName}`;
}

/**
 * 秒数を YouTube タイムスタンプ（MM:SS または H:MM:SS）に変換
 */
export function formatTimestamp(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const seconds = sec % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

/**
 * シーン区切り `---` で分割する（コードブロック内の `---` は無視する）
 */
function splitIntoRawScenes(body: string): string[] {
  const lines = body.split('\n');
  const scenes: string[] = [];
  let current: string[] = [];
  let inCodeFence = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      inCodeFence = !inCodeFence;
      current.push(line);
      continue;
    }
    if (!inCodeFence && /^---+$/.test(trimmed)) {
      if (current.some((l) => l.trim().length > 0)) {
        scenes.push(current.join('\n'));
      }
      current = [];
      continue;
    }
    current.push(line);
  }

  if (current.some((l) => l.trim().length > 0)) {
    scenes.push(current.join('\n'));
  }

  return scenes;
}

/**
 * セリフのテキスト・話者・速度からクライアント側の一致判定キーを作る
 */
export function buildDialogueKey(
  plainText: string,
  speaker: string,
  speed: number,
): string {
  return `${plainText.trim()}|${speaker.trim()}|${Number(speed).toFixed(2)}`;
}

export interface ParseOptions {
  /** シーンIDごとの余白・速度微調整オーバーライド */
  sceneOverrides?: Record<string, SceneTimingOverride>;
  /** ステップ3連携用：dialogueKeyごとの同期済み音声データ */
  syncedAudioMap?: Record<string, SyncedAudioEntry>;
  /** フロントマターより先に適用する、共通の設定（`key: value` の行） */
  defaults?: string;
}

export function parseCodemoMarkdown(
  markdown: string,
  options: ParseOptions = {},
): ParsedProject {
  const warnings: string[] = [];
  const { config, body } = parseFrontmatter(markdown, options.defaults ?? '', warnings);
  const rawScenes = splitIntoRawScenes(body);
  const { sceneOverrides = {}, syncedAudioMap = {} } = options;

  const scenes: ParsedScene[] = [];
  const chapters: ChapterEntry[] = [];
  const usedSpeakerSet = new Set<string>();

  let currentChapter = config.title;
  let cursorFrame = 0;

  rawScenes.forEach((rawScene, sceneIndex) => {
    const sceneId = `scene-${sceneIndex + 1}`;
    const override = sceneOverrides[sceneId] ?? {};
    const speedMultiplier = override.speedMultiplier ?? 1.0;
    const extraPaddingSec = override.extraPaddingSec ?? 0;

    let explicitLayout: SceneLayout | undefined;
    let chapterHeading: string | undefined;
    let codeBlock: CodeBlockData | undefined;
    let consoleOutput: string | undefined;
    let consoleTitle: string | undefined;
    let consoleHighlightLines: number[] | undefined;
    let point: string | undefined;
    let currentSpeaker = config.default_speaker;
    let pendingSe: string | undefined;

    const items: TimelineItem[] = [];
    const lines = rawScene.split('\n');
    let i = 0;

    while (i < lines.length) {
      const rawLine = lines[i];
      const trimmed = rawLine.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      // コードブロック（```lang {highlight} ... ```）
      if (trimmed.startsWith('```')) {
        const fenceInfo = trimmed.slice(3).trim();
        const codeLines: string[] = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i++;
        }
        // 閉じフェンスをスキップ
        if (i < lines.length) i++;

        const codeText = codeLines.join('\n');
        const infoMatch = fenceInfo.match(/^([a-zA-Z0-9_+-]+)?(?:\s+(\{[^}]+\}))?/);
        const lang = (infoMatch?.[1] || 'text').toLowerCase();
        const highlightSpec = infoMatch?.[2];
        const title = fenceInfo.match(/\btitle="([^"]*)"/)?.[1];

        if (lang === 'console' || lang === 'output' || lang === 'terminal') {
          consoleOutput = codeText;
          consoleTitle = title;
          consoleHighlightLines = parseHighlightLines(highlightSpec);
        } else {
          codeBlock = {
            lang,
            code: codeText,
            highlightLines: parseHighlightLines(highlightSpec),
            title,
          };
        }
        continue;
      }

      // チャプター見出し (# タイトル)
      const headingMatch = trimmed.match(/^#\s+(.+)$/);
      if (headingMatch) {
        chapterHeading = headingMatch[1].trim();
        currentChapter = chapterHeading;
        i++;
        continue;
      }

      // [LAYOUT: ...]
      const layoutMatch = trimmed.match(/^\[LAYOUT:\s*([a-z-]+)\s*\]$/i);
      if (layoutMatch) {
        const val = layoutMatch[1].toLowerCase();
        if (val === 'title' || val === 'code-split' || val === 'code-console') {
          explicitLayout = val;
        }
        i++;
        continue;
      }

      // [SPEAKER: ...]
      const speakerMatch = trimmed.match(/^\[SPEAKER:\s*(.+?)\s*\]$/i);
      if (speakerMatch) {
        currentSpeaker = speakerMatch[1].trim();
        i++;
        continue;
      }

      // [SE: ...]
      const seMatch = trimmed.match(/^\[SE:\s*(.+?)\s*\]$/i);
      if (seMatch) {
        pendingSe = seMatch[1].trim();
        i++;
        continue;
      }

      // [POINT: ...]
      const pointMatch = trimmed.match(/^\[POINT:\s*(.+?)\s*\]$/i);
      if (pointMatch) {
        point = pointMatch[1].trim();
        i++;
        continue;
      }

      // [WAIT: 0.5]
      const waitMatch = trimmed.match(/^\[WAIT:\s*([\d.]+)\s*\]$/i);
      if (waitMatch) {
        const waitSec = Math.max(0.1, Number(waitMatch[1]) || 0.5);
        const durationFrames = Math.max(1, Math.round(waitSec * VIDEO_FPS));
        items.push({
          id: `${sceneId}-item-${items.length + 1}`,
          kind: 'wait',
          plainText: '',
          rawText: trimmed,
          segments: [],
          speaker: currentSpeaker,
          speed: config.default_speed * speedMultiplier,
          se: pendingSe,
          durationSec: waitSec,
          startFrame: 0,
          durationFrames,
        });
        pendingSe = undefined;
        i++;
        continue;
      }

      // 通常のナレーション行（1行＝1セリフ）
      const { segments, plainText } = parseSubtitleSegments(trimmed);
      if (plainText.trim().length > 0) {
        const itemId = `${sceneId}-item-${items.length + 1}`;
        const effectiveSpeed = Math.round(config.default_speed * speedMultiplier * 100) / 100;
        const dialogueKey = buildDialogueKey(plainText, currentSpeaker, effectiveSpeed);
        const synced = syncedAudioMap[dialogueKey];
        // 実測WAVがある場合は末尾に0.15sの自然な息継ぎ余韻を足してフレーム算出
        const durationSec = synced
          ? Math.round((synced.durationSec + 0.15) * 1000) / 1000
          : estimateDialogueDurationSec(plainText, effectiveSpeed);
        const durationFrames = Math.max(1, Math.round(durationSec * VIDEO_FPS));

        usedSpeakerSet.add(currentSpeaker);
        items.push({
          id: itemId,
          kind: 'dialogue',
          plainText,
          rawText: trimmed,
          segments,
          speaker: currentSpeaker,
          speed: effectiveSpeed,
          se: pendingSe,
          durationSec,
          startFrame: 0,
          durationFrames,
          dialogueKey,
          audioHash: synced?.audioHash,
          audioUrl: synced?.audioUrl,
          audioCached: synced?.cached,
          resolvedSpeakerLabel: synced?.resolvedSpeakerLabel,
          isAudioSynced: Boolean(synced),
        });
        pendingSe = undefined;
      }
      i++;
    }

    // レイアウト自動推定（明示指定がない場合）
    const layout: SceneLayout =
      explicitLayout ??
      (consoleOutput !== undefined
        ? 'code-console'
        : codeBlock !== undefined
          ? 'code-split'
          : 'title');

    const sceneStartFrame = cursorFrame;
    const sceneStartSec = sceneStartFrame / VIDEO_FPS;

    if (chapterHeading) {
      chapters.push({
        title: chapterHeading,
        startSec: sceneStartSec,
        timestamp: formatTimestamp(sceneStartSec),
        sceneIndex,
      });
    }

    // 各アイテムの絶対フレームを割り当て
    let sceneInnerFrame = 0;
    for (const item of items) {
      item.startFrame = sceneStartFrame + sceneInnerFrame;
      sceneInnerFrame += item.durationFrames;
    }

    // シーン末尾の余白（アイテムが0個の場合は最低尺を確保）
    const paddingFrames = Math.max(0, Math.round(extraPaddingSec * VIDEO_FPS));
    const minFrames =
      items.length === 0 ? Math.round(MIN_EMPTY_SCENE_SEC * VIDEO_FPS) : 15;
    const sceneDurationFrames = Math.max(minFrames, sceneInnerFrame) + paddingFrames;

    cursorFrame += sceneDurationFrames;

    scenes.push({
      id: sceneId,
      index: sceneIndex,
      layout,
      chapterHeading,
      activeChapter: currentChapter,
      codeBlock,
      consoleOutput,
      consoleTitle,
      consoleHighlightLines,
      point,
      items,
      extraPaddingSec,
      startFrame: sceneStartFrame,
      durationFrames: sceneDurationFrames,
      startSec: sceneStartSec,
      durationSec: sceneDurationFrames / VIDEO_FPS,
    });
  });

  // 使用話者からクレジットを重複排除して生成
  const usedSpeakers = Array.from(usedSpeakerSet);
  const credits = Array.from(
    new Set(usedSpeakers.map(formatSpeakerCredit).filter(Boolean)),
  );

  // エンディングクレジット尺
  let endingCreditStartFrame: number | undefined;
  let endingCreditDurationFrames = 0;
  if (config.show_ending_credit && credits.length > 0) {
    endingCreditStartFrame = cursorFrame;
    endingCreditDurationFrames = Math.round(ENDING_CREDIT_SEC * VIDEO_FPS);
    cursorFrame += endingCreditDurationFrames;
  }

  const totalFrames = Math.max(VIDEO_FPS, cursorFrame);
  const totalSec = totalFrames / VIDEO_FPS;

  // YouTube 概要欄テキスト生成
  const descriptionLines: string[] = [config.title, ''];
  if (chapters.length > 0) {
    descriptionLines.push('【目次】');
    for (const ch of chapters) {
      descriptionLines.push(`${ch.timestamp} ${ch.title}`);
    }
    descriptionLines.push('');
  }
  if (credits.length > 0) {
    descriptionLines.push('【音声クレジット】');
    descriptionLines.push(credits.join(' / '));
  }

  return {
    config,
    scenes,
    chapters,
    usedSpeakers,
    credits,
    endingCreditStartFrame,
    endingCreditDurationFrames,
    totalFrames,
    totalSec,
    youtubeDescription: descriptionLines.join('\n').trim(),
    warnings,
  };
}
