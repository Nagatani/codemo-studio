'use client';

import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import type { CodeBlockData, HighlightedLine } from '../lib/types';

interface CodeBlockViewProps {
  codeBlock: CodeBlockData;
  highlightedLines?: HighlightedLine[];
  /** シーン内のローカルフレーム（0始まり） */
  localFrame: number;
}

const FONT_MONO =
  '"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

export const CodeBlockView: React.FC<CodeBlockViewProps> = ({
  codeBlock,
  highlightedLines,
  localFrame,
}) => {
  const { fps } = useVideoConfig();
  const enter = spring({
    frame: localFrame,
    fps,
    config: { damping: 18, stiffness: 140 },
  });

  const lines: HighlightedLine[] =
    highlightedLines && highlightedLines.length > 0
      ? highlightedLines
      : codeBlock.code.split('\n').map((content, idx) => ({
          lineNumber: idx + 1,
          tokens: [{ content, color: '#e2e8f0' }],
        }));

  const hasFocus = codeBlock.highlightLines.length > 0;
  const focusSet = new Set(codeBlock.highlightLines);

  // フォーカス演出のスムーズなフェードイン
  const dimOpacity = interpolate(localFrame, [0, 14], [0.85, 0.28], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // 行数に応じてフォントサイズを自動調整
  const lineCount = lines.length;
  const fontSize = lineCount <= 6 ? 38 : lineCount <= 10 ? 31 : lineCount <= 15 ? 25 : 21;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        backgroundColor: '#0d1117',
        borderRadius: 20,
        border: '1px solid rgba(148, 163, 184, 0.22)',
        boxShadow: '0 24px 60px rgba(0, 0, 0, 0.45)',
        overflow: 'hidden',
        transform: `translateY(${interpolate(enter, [0, 1], [18, 0])}px)`,
        opacity: interpolate(enter, [0, 1], [0, 1]),
      }}
    >
      {/* VS Code 風ウィンドウヘッダー */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '16px 24px',
          backgroundColor: '#161b22',
          borderBottom: '1px solid rgba(148, 163, 184, 0.14)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span
            style={{
              width: 14,
              height: 14,
              borderRadius: '50%',
              backgroundColor: '#ff5f56',
              display: 'inline-block',
            }}
          />
          <span
            style={{
              width: 14,
              height: 14,
              borderRadius: '50%',
              backgroundColor: '#ffbd2e',
              display: 'inline-block',
            }}
          />
          <span
            style={{
              width: 14,
              height: 14,
              borderRadius: '50%',
              backgroundColor: '#27c93f',
              display: 'inline-block',
            }}
          />
          <span
            style={{
              marginLeft: 12,
              fontFamily: FONT_MONO,
              fontSize: 20,
              color: '#94a3b8',
              letterSpacing: '0.02em',
            }}
          >
            main.{codeBlock.lang === 'python' ? 'py' : codeBlock.lang}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {hasFocus && (
            <span
              style={{
                fontFamily: FONT_MONO,
                fontSize: 17,
                color: '#38bdf8',
                backgroundColor: 'rgba(56, 189, 248, 0.14)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                padding: '4px 12px',
                borderRadius: 999,
              }}
            >
              Focus: L{codeBlock.highlightLines.join(', ')}
            </span>
          )}
          <span
            style={{
              fontFamily: FONT_MONO,
              fontSize: 17,
              textTransform: 'uppercase',
              color: '#cbd5e1',
              backgroundColor: 'rgba(148, 163, 184, 0.14)',
              padding: '4px 12px',
              borderRadius: 8,
            }}
          >
            {codeBlock.lang}
          </span>
        </div>
      </div>

      {/* コード本体 */}
      <div
        style={{
          flex: 1,
          padding: '28px 0',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          fontFamily: FONT_MONO,
          fontSize,
          lineHeight: 1.65,
        }}
      >
        {lines.map((line) => {
          const isFocused = !hasFocus || focusSet.has(line.lineNumber);
          const lineOpacity = isFocused ? 1 : dimOpacity;
          const showHighlightBg = hasFocus && focusSet.has(line.lineNumber);

          return (
            <div
              key={line.lineNumber}
              style={{
                display: 'flex',
                alignItems: 'baseline',
                padding: '6px 28px 6px 20px',
                opacity: lineOpacity,
                backgroundColor: showHighlightBg
                  ? 'rgba(56, 189, 248, 0.13)'
                  : 'transparent',
                borderLeft: showHighlightBg
                  ? '5px solid #38bdf8'
                  : '5px solid transparent',
              }}
            >
              <span
                style={{
                  width: 56,
                  flexShrink: 0,
                  textAlign: 'right',
                  paddingRight: 24,
                  color: showHighlightBg ? '#38bdf8' : '#475569',
                  userSelect: 'none',
                  fontSize: fontSize * 0.78,
                }}
              >
                {line.lineNumber}
              </span>
              <span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {line.tokens.length === 0 ? (
                  '\u00A0'
                ) : (
                  line.tokens.map((token, tIdx) => (
                    <span
                      key={tIdx}
                      style={{
                        color: token.color ?? '#e2e8f0',
                        fontStyle: token.fontStyle === 1 ? 'italic' : 'normal',
                        fontWeight: token.fontStyle === 2 ? 700 : 400,
                      }}
                    >
                      {token.content}
                    </span>
                  ))
                )}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
