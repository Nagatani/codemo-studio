/** 等幅フォントでの表示幅（半角を1とする。全角は約1.67） */
export function monoWidth(text: string): number {
  let width = 0;
  for (const ch of text.replace(/\t/g, '    ')) width += /[\x20-\x7e]/.test(ch) ? 1 : 1.67;
  return width;
}

const MONO_ADVANCE = 0.61; // 半角1文字の幅（em）
const CONSOLE_LINE_HEIGHT = 1.5;

/** 画面の寸法（px）。ウィンドウの下に、ポイントと2行の字幕の場所を必ず空ける */
export const AREA_WIDTH = 1792;
export const WINDOW_HEIGHT = 640;
export const WINDOW_GAP = 28;
export const TITLE_BAR = 52;
const PADDING_Y = 32; // ウィンドウの中の上下の余白の合計
const CODE_MARGIN_X = 116; // 行番号と左右の余白
const CONSOLE_MARGIN_X = 64;

/** コードの文字の大きさと行の高さ。枠の幅と高さに収まるように決める */
export function fitCode(lines: string[], windowWidth: number, windowHeight: number, max = 42) {
  const dense = lines.length > 10;
  const rowPadding = dense ? 0 : 5;
  const lineHeight = dense ? 1.45 : 1.6;
  const longest = Math.max(1, ...lines.map(monoWidth));
  const fontSize = Math.min(
    max,
    ((windowHeight - TITLE_BAR - PADDING_Y) / Math.max(1, lines.length) - rowPadding * 2) / lineHeight,
    (windowWidth - CODE_MARGIN_X) / (longest * MONO_ADVANCE),
  );
  return { fontSize: Math.max(16, Math.floor(fontSize)), lineHeight, rowPadding };
}

function consoleRows(lines: string[], size: number, windowWidth: number): number {
  const perRow = Math.max(1, Math.floor((windowWidth - CONSOLE_MARGIN_X) / (size * MONO_ADVANCE)));
  return lines.reduce((n, l) => n + Math.max(1, Math.ceil(monoWidth(l) / perRow)), 0);
}

/** 実行結果の文字の大きさ。先頭のコマンドの行も数える */
export function fitConsole(lines: string[], windowWidth: number, windowHeight: number, max = 38): number {
  let size = max;
  while (size > 16) {
    const height = consoleRows(lines, size, windowWidth) * size * CONSOLE_LINE_HEIGHT;
    // 24pxまでは、折り返さずに縮める
    const wrapped = consoleRows(lines, size, windowWidth) > lines.length;
    if (height <= windowHeight - TITLE_BAR - PADDING_Y && (!wrapped || size <= 24)) break;
    size--;
  }
  return size;
}

export interface CodeConsolePlan {
  stacked: boolean;
  code: { width: number; height: number };
  console: { width: number; height: number; fontSize: number };
}

/**
 * コードと実行結果の並べ方。左右の幅の割合をいくつか試し、小さいほうの文字がいちばん大きくなるものを選ぶ。
 * 長いエラーなどで文字が小さくなるときは、上下に並べて幅を広く使う
 */
export function planCodeConsole(code: string[], output: string[]): CodeConsolePlan {
  const width = AREA_WIDTH - WINDOW_GAP;
  let best: CodeConsolePlan | undefined;
  let bestScore = -Infinity;
  for (const ratio of [0.56, 0.5, 0.6, 0.45, 0.65, 0.4]) {
    const left = Math.round(width * ratio);
    const fontSize = fitConsole(output, width - left, WINDOW_HEIGHT);
    const wraps = consoleRows(output, fontSize, width - left) > output.length;
    const score =
      Math.min(fitCode(code, left, WINDOW_HEIGHT).fontSize, fontSize) -
      Math.abs(ratio - 0.56) * 10 -
      (wraps ? 3 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = {
        stacked: false,
        code: { width: left, height: WINDOW_HEIGHT },
        console: { width: width - left, height: WINDOW_HEIGHT, fontSize },
      };
    }
  }

  const height = WINDOW_HEIGHT - 20;
  for (let size = 36; size > bestScore + 2; size--) {
    const fit = fitCode(code, AREA_WIDTH, Infinity, size);
    const codeHeight =
      TITLE_BAR + PADDING_Y + code.length * (fit.fontSize * fit.lineHeight + fit.rowPadding * 2);
    const outputHeight =
      TITLE_BAR + PADDING_Y + consoleRows(output, size, AREA_WIDTH) * size * CONSOLE_LINE_HEIGHT;
    if (codeHeight + outputHeight <= height) {
      return {
        stacked: true,
        code: { width: AREA_WIDTH, height: Math.ceil(codeHeight) + 2 },
        console: { width: AREA_WIDTH, height: height - Math.ceil(codeHeight) - 2, fontSize: size },
      };
    }
  }
  return best!;
}
