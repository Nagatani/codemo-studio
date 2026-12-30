import type { StyleConfig } from './style.ts';

export const VIDEO_FPS = 30;
export const VIDEO_WIDTH = 1920;
export const VIDEO_HEIGHT = 1080;

export type SceneLayout = 'title' | 'code-split' | 'code-console';

export interface ProjectConfig {
  title: string;
  default_speaker: string;
  default_speed: number;
  bgm?: string;
  bgm_volume: number;
  show_ending_credit: boolean;
  style: StyleConfig;
}

export interface SubtitleSegment {
  text: string;
  kind: 'normal' | 'bold' | 'code';
}

export interface TimelineItem {
  id: string;
  kind: 'dialogue' | 'wait';
  /** 読み上げ用プレーンテキスト（wait時は空文字） */
  plainText: string;
  /** マークアップ付き元の行 */
  rawText: string;
  /** 字幕描画用のセグメント配列 */
  segments: SubtitleSegment[];
  speaker: string;
  speed: number;
  /** このアイテム開始時に鳴らすSE名（あれば） */
  se?: string;
  /** 秒数（MVPでは文字数推定、Step 3でWAV実測値に置換可能） */
  durationSec: number;
  /** 動画全体での開始フレーム（30fps） */
  startFrame: number;
  /** 動画全体でのフレーム数 */
  durationFrames: number;
  /** ステップ3の音声キャッシュ用キーの元になるハッシュ対象 */
  audioHash?: string;
  /** テキスト+話者+速度の安定キー（未変更セリフの同期状態維持用） */
  dialogueKey?: string;
  /** 同期済みのWAV配信URL（例: /api/audio/<hash>） */
  audioUrl?: string;
  /** キャッシュヒットしたかどうか */
  audioCached?: boolean;
  /** VOICEVOX側で解決された話者ラベル */
  resolvedSpeakerLabel?: string;
  /** 実測WAV長で同期されているかどうか */
  isAudioSynced?: boolean;
}

export interface CodeBlockData {
  lang: string;
  code: string;
  /** 1-indexed の強調表示対象行番号。空配列なら全行を通常表示 */
  highlightLines: number[];
  /** ウィンドウの見出し（例: HelloWorld.java）。省略時は出さない */
  title?: string;
}

export interface ParsedScene {
  id: string;
  index: number;
  layout: SceneLayout;
  /** このシーンで定義された # 見出し（なければ undefined） */
  chapterHeading?: string;
  /** 画面上部に常時表示する現在チャプター名（前シーンから引き継ぎ） */
  activeChapter: string;
  codeBlock?: CodeBlockData;
  consoleOutput?: string;
  /** 実行結果の上に出すコマンド（例: $ java HelloWorld） */
  consoleTitle?: string;
  /** 実行結果のうち注目させる行（1始まり、コマンドの行は数えない） */
  consoleHighlightLines?: number[];
  point?: string;
  items: TimelineItem[];
  /** シーン末尾の追加余白秒数（UI微調整用） */
  extraPaddingSec: number;
  startFrame: number;
  durationFrames: number;
  startSec: number;
  durationSec: number;
}

export interface ChapterEntry {
  title: string;
  startSec: number;
  timestamp: string;
  sceneIndex: number;
}

export interface ParsedProject {
  config: ProjectConfig;
  scenes: ParsedScene[];
  chapters: ChapterEntry[];
  /** 動画内で使用された話者名（重複排除済み） */
  usedSpeakers: string[];
  /** クレジット表示用文字列の配列（例: "VOICEVOX Nemo", "VOICEVOX:No.7"） */
  credits: string[];
  /** エンディングクレジットの開始フレーム（show_ending_creditがtrueのとき） */
  endingCreditStartFrame?: number;
  endingCreditDurationFrames: number;
  totalFrames: number;
  totalSec: number;
  youtubeDescription: string;
  /** 設定の書き間違いなど、作成者に知らせること */
  warnings: string[];
}

export interface HighlightedToken {
  content: string;
  color?: string;
  fontStyle?: number;
}

export interface HighlightedLine {
  lineNumber: number;
  tokens: HighlightedToken[];
}

export interface HighlightedCodeMap {
  /** scene.id -> HighlightedLine[] */
  [sceneId: string]: HighlightedLine[];
}

export interface SyncedAudioEntry {
  audioHash: string;
  audioUrl: string;
  durationSec: number;
  cached: boolean;
  speakerId: number;
  resolvedSpeakerLabel: string;
}

export interface SceneTimingOverride {
  extraPaddingSec?: number;
  speedMultiplier?: number;
}
