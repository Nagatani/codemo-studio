/** 等幅フォントでの表示幅（半角を1とする。全角は約1.67） */
export function monoWidth(text: string): number {
  let width = 0;
  for (const ch of text.replace(/\t/g, '    ')) width += /[\x20-\x7e]/.test(ch) ? 1 : 1.67;
  return width;
}

const MONO_ADVANCE = 0.61; // 半角1文字の幅（em）

/** コードの文字の大きさと行の高さ。枠の幅と高さに収まるように決める */
export function fitCode(lines: string[], width: number, height: number) {
  const rowPadding = lines.length > 10 ? 2 : 6;
  const lineHeight = lines.length > 10 ? 1.5 : 1.65;
  const longest = Math.max(1, ...lines.map(monoWidth));
  const fontSize = Math.min(
    38,
    (height / Math.max(1, lines.length) - rowPadding * 2) / lineHeight,
    width / (longest * MONO_ADVANCE),
  );
  return { fontSize: Math.max(16, Math.floor(fontSize)), lineHeight, rowPadding };
}

/** 実行結果の文字の大きさ。24pxまでは折り返さずに縮め、それでも長い行は折り返す */
export function fitConsole(text: string, width: number, height: number): number {
  const widths = text.split('\n').map(monoWidth);
  const longest = Math.max(1, ...widths);
  let size = Math.min(38, Math.max(24, Math.floor(width / (longest * MONO_ADVANCE))));
  while (size > 16) {
    const perRow = Math.max(1, Math.floor(width / (size * MONO_ADVANCE)));
    const rows = widths.reduce((n, w) => n + Math.max(1, Math.ceil(w / perRow)), 0);
    if (rows * size * 1.6 <= height) break;
    size--;
  }
  return size;
}
