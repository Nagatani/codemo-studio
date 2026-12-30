'use client';

import React from 'react';
import { interpolate, spring, useVideoConfig } from 'remotion';
import { alpha, type VideoTheme } from '../lib/style';
import type { CodeBlockData, HighlightedLine } from '../lib/types';
import { fitCode } from './fitText';
import { Window } from './Window';

interface CodeBlockViewProps {
  codeBlock: CodeBlockData;
  highlightedLines?: HighlightedLine[];
  /** シーン内のローカルフレーム（0始まり） */
  localFrame: number;
  theme: VideoTheme;
  width: number;
  height: number;
  /** 文字の大きさの上限（px） */
  maxFontSize?: number;
  showLineNumbers: boolean;
  /** 前のシーンと同じコードなら、出てくる動きを付けない */
  continued: boolean;
  /** 前のシーンでの注目行（同じコードのとき） */
  previousHighlight?: number[];
}

/** 注目していない行の濃さ。前後の流れも読めるように、薄くしすぎない */
const DIMMED = 0.5;

export const CodeBlockView: React.FC<CodeBlockViewProps> = ({
  codeBlock,
  highlightedLines,
  localFrame,
  theme,
  width,
  height,
  maxFontSize,
  showLineNumbers,
  continued,
  previousHighlight = [],
}) => {
  const { fps } = useVideoConfig();
  const enter = continued ? 1 : spring({ frame: localFrame, fps, config: { damping: 20, stiffness: 140 } });

  const lines: HighlightedLine[] =
    highlightedLines && highlightedLines.length > 0
      ? highlightedLines
      : codeBlock.code.split('\n').map((content, idx) => ({ lineNumber: idx + 1, tokens: [{ content }] }));

  // 注目行は、前のシーンの状態からなめらかに移す
  const shift = interpolate(localFrame, [0, 10], [0, 1], { extrapolateRight: 'clamp' });
  const strength = (focus: number[], line: number) => (focus.length === 0 || focus.includes(line) ? 1 : DIMMED);
  const mark = (focus: number[], line: number) => (focus.includes(line) ? 1 : 0);
  const blend = (value: (focus: number[], line: number) => number, line: number) =>
    interpolate(shift, [0, 1], [value(previousHighlight, line), value(codeBlock.highlightLines, line)]);

  const { fontSize, lineHeight, rowPadding } = fitCode(codeBlock.code.split('\n'), width, height, maxFontSize);

  return (
    <Window
      theme={theme}
      title={codeBlock.title}
      width={width}
      height={height}
      style={{ opacity: enter, transform: `translateY(${interpolate(enter, [0, 1], [14, 0])}px)` }}
    >
      <div
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          fontSize,
          lineHeight,
        }}
      >
        {lines.map((line) => {
          const marked = blend(mark, line.lineNumber);
          return (
            <div
              key={line.lineNumber}
              style={{
                display: 'flex',
                alignItems: 'baseline',
                padding: `${rowPadding}px 28px ${rowPadding}px 22px`,
                backgroundColor: alpha(theme.panel.accent, 0.18 * marked),
                borderLeft: `6px solid ${alpha(theme.panel.accent, marked)}`,
              }}
            >
              {showLineNumbers && (
                <span
                  style={{
                    width: 36,
                    flexShrink: 0,
                    textAlign: 'right',
                    marginRight: 24,
                    color: marked > 0.5 ? theme.panel.accent : theme.panel.muted,
                    fontWeight: marked > 0.5 ? 700 : 400,
                    fontSize: fontSize * 0.78,
                  }}
                >
                  {line.lineNumber}
                </span>
              )}
              <span
                style={{
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  opacity: blend(strength, line.lineNumber),
                }}
              >
                {line.tokens.every((token) => token.content === '')
                  ? '\u00A0'
                  : line.tokens.map((token, tIdx) => (
                      <span
                        key={tIdx}
                        style={{
                          color: token.color ?? theme.panel.text,
                          fontStyle: token.fontStyle === 1 ? 'italic' : 'normal',
                          fontWeight: token.fontStyle === 2 ? 700 : 400,
                        }}
                      >
                        {token.content}
                      </span>
                    ))}
              </span>
            </div>
          );
        })}
      </div>
    </Window>
  );
};
