/** 動画の見た目（配色と、画面に出す情報）の設定 */

export interface VideoTheme {
  /** 背景。2色以上なら左上から右下へのグラデーション */
  background: string[];
  /** 背景の上に直接置く文字 */
  onBackground: string;
  /** 字幕とポイントの面と文字 */
  card: string;
  text: string;
  border: string;
  /** 見出し・進捗バー・字幕内のコード */
  accent: string;
  /** 字幕の太字とポイント */
  highlight: string;
  shadow: string;
  /** コードとターミナルの枠の中の配色 */
  panel: PanelTheme;
}

export interface PanelTheme {
  background: string;
  header: string;
  border: string;
  text: string;
  muted: string;
  /** 注目行 */
  accent: string;
  error: string;
  /** Shiki のテーマ名 */
  codeTheme: string;
}

export type ThemeName = 'light' | 'white' | 'dark' | 'chalkboard' | 'contrast';

const DARK_PANEL: PanelTheme = {
  background: '#0d1117',
  header: '#1a2130',
  border: 'rgba(148, 163, 184, 0.28)',
  text: '#f1f5f9',
  muted: '#a3b1c6',
  accent: '#38bdf8',
  error: '#fda4af',
  codeTheme: 'github-dark-default',
};

const LIGHT: VideoTheme = {
  background: ['#e8eef5'],
  onBackground: '#0f172a',
  card: '#ffffff',
  text: '#0f172a',
  border: 'rgba(71, 85, 105, 0.35)',
  accent: '#0369a1',
  highlight: '#b45309',
  shadow: 'rgba(15, 23, 42, 0.14)',
  panel: DARK_PANEL,
};

export const THEMES: Record<ThemeName, VideoTheme> = {
  /** 明るい背景に、暗いコードの枠 */
  light: LIGHT,
  /** コードの枠も明るくする */
  white: {
    ...LIGHT,
    panel: {
      background: '#ffffff',
      header: '#dbe4ee',
      border: LIGHT.border,
      text: '#0f172a',
      muted: '#475569',
      accent: '#0369a1',
      error: '#be123c',
      codeTheme: 'github-light-default',
    },
  },
  dark: {
    background: ['#0f172a'],
    onBackground: '#f8fafc',
    card: '#1e293b',
    text: '#f1f5f9',
    border: 'rgba(148, 163, 184, 0.28)',
    accent: '#38bdf8',
    highlight: '#fde047',
    shadow: 'rgba(0, 0, 0, 0.4)',
    panel: DARK_PANEL,
  },
  chalkboard: {
    background: ['#24483b'],
    onBackground: '#f7faf5',
    card: '#142b23',
    text: '#f7faf5',
    border: 'rgba(214, 232, 220, 0.3)',
    accent: '#86efac',
    highlight: '#fde68a',
    shadow: 'rgba(0, 0, 0, 0.3)',
    panel: {
      ...DARK_PANEL,
      background: '#142b23',
      header: '#1c3a2f',
      border: 'rgba(214, 232, 220, 0.3)',
      text: '#f7faf5',
      muted: '#b9cfc3',
      accent: '#86efac',
      error: '#fecaca',
    },
  },
  contrast: {
    background: ['#000000'],
    onBackground: '#ffffff',
    card: '#000000',
    text: '#ffffff',
    border: '#8a8a8a',
    accent: '#22d3ee',
    highlight: '#ffeb3b',
    shadow: 'transparent',
    panel: {
      background: '#0a0c10',
      header: '#262626',
      border: '#8a8a8a',
      text: '#ffffff',
      muted: '#d4d4d4',
      accent: '#22d3ee',
      error: '#ffb4b4',
      codeTheme: 'github-dark-high-contrast',
    },
  },
};

export interface StyleConfig {
  theme?: ThemeName;
  background_color?: string[];
  accent_color?: string;
  highlight_color?: string;
  background_glow: boolean;
  show_progress: boolean;
  show_chapter: boolean;
  show_line_numbers: boolean;
  show_video_title: boolean;
  show_scene_number: boolean;
  show_speaker: boolean;
  ending_message: string;
}

/** 視聴者の理解に関わる情報だけを、はじめから表示する */
export const DEFAULT_STYLE: StyleConfig = {
  background_glow: true,
  show_progress: true,
  show_chapter: true,
  show_line_numbers: true,
  show_video_title: false,
  show_scene_number: false,
  show_speaker: false,
  ending_message: 'ご視聴ありがとうございました',
};

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

function toRgb(hex: string): [number, number, number] {
  const h = hex.length === 4 ? hex.slice(1).replace(/./g, '$&$&') : hex.slice(1);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

/** #rrggbb に透明度を付ける */
export function alpha(hex: string, opacity: number): string {
  return `rgba(${toRgb(hex).join(', ')}, ${opacity})`;
}

function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function isLight(colors: string[]): boolean {
  return colors.reduce((n, c) => n + luminance(c), 0) / colors.length > 0.18;
}

/** 指定された色が面の上で読みにくいときは、読める濃さ（コントラスト比4.5）まで白か黒を混ぜる */
function readableOn(color: string, surface: string): string {
  const target = isLight([surface]) ? 0 : 255;
  const base = luminance(surface);
  const rgb = toRgb(color);
  for (let mix = 0; ; mix += 0.05) {
    const hex = `#${rgb.map((v) => Math.round(v + (target - v) * Math.min(1, mix)).toString(16).padStart(2, '0')).join('')}`;
    const l = luminance(hex);
    if (mix >= 1 || (Math.max(l, base) + 0.05) / (Math.min(l, base) + 0.05) >= 4.5) return hex;
  }
}

/** 見た目のキーなら設定して true を返す。値が正しくなければ warnings に書き、元の値を保つ */
export function applyStyleKey(
  style: StyleConfig,
  key: string,
  value: string,
  warnings: string[],
): boolean {
  const colors = value.split(',').map((c) => c.trim());
  switch (key) {
    case 'theme':
      if (Object.hasOwn(THEMES, value)) style.theme = value as ThemeName;
      else warnings.push(`theme: "${value}" is unknown (use ${Object.keys(THEMES).join(', ')})`);
      return true;
    case 'background_color':
      if (colors.every((c) => HEX.test(c))) style.background_color = colors;
      else warnings.push(`background_color: "${value}" must be "#rrggbb" or "#rrggbb, #rrggbb"`);
      return true;
    case 'accent_color':
    case 'highlight_color':
      if (HEX.test(value)) style[key] = value;
      else warnings.push(`${key}: "${value}" must be "#rrggbb"`);
      return true;
    case 'ending_message':
      style.ending_message = value;
      return true;
    case 'background_glow':
    case 'show_progress':
    case 'show_chapter':
    case 'show_line_numbers':
    case 'show_video_title':
    case 'show_scene_number':
    case 'show_speaker':
      if (/^(true|false)$/i.test(value)) style[key] = value.toLowerCase() === 'true';
      else warnings.push(`${key}: "${value}" must be true or false`);
      return true;
  }
  return false;
}

/** 設定から実際の配色を決める。背景色だけを指定したときは、明るさに合うテーマを土台にする */
export function resolveTheme(style: StyleConfig): VideoTheme {
  const { background_color: bg, accent_color: accent, highlight_color: highlight } = style;
  const base = THEMES[style.theme ?? (bg && !isLight(bg) ? 'dark' : 'light')];
  return {
    ...base,
    background: bg ?? base.background,
    onBackground: bg ? (isLight(bg) ? '#0f172a' : '#f8fafc') : base.onBackground,
    accent: accent ? readableOn(accent, base.card) : base.accent,
    highlight: highlight ? readableOn(highlight, base.card) : base.highlight,
    panel: accent
      ? { ...base.panel, accent: readableOn(accent, base.panel.background) }
      : base.panel,
  };
}
